'use strict';

const net = require('node:net');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const { changed } = require('./public/core');

function packet(opcode, payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  const header = Buffer.alloc(8);
  header.writeUInt32LE(opcode, 0);
  header.writeUInt32LE(body.length, 4);
  return Buffer.concat([header, body]);
}

function command(activity) {
  return {
    cmd: 'SET_ACTIVITY',
    args: { pid: process.pid, activity },
    nonce: crypto.randomUUID()
  };
}

class DiscordIPC extends EventEmitter {
  constructor() {
    super();
    this.clientId = '';
    this.socket = null;
    this.ready = false;
    this.closed = false;
    this.generation = 0;
    this.retry = null;
    this.flushTimer = null;
    this.last = null;
    this.lastKey = '';
    this.desired = null;
    this.desiredKey = '';
    this.lastSent = 0;
    this.message = '';
    this.pending = false;
  }

  connect(id) {
    this.disconnect();
    this.closed = false;
    this.clientId = String(id || '');
    this.message = '';

    if (this.clientId) this.tryPipe(0, this.generation);
    this.emit('status');
  }

  tryPipe(index, generation) {
    if (generation !== this.generation || this.closed) return;

    if (index > 9) {
      this.retry = setTimeout(() => this.tryPipe(0, generation), 4000);
      return;
    }

    const path = '\\\\?\\pipe\\discord-ipc-' + index;
    const socket = net.createConnection(path);
    this.socket = socket;
    let buffer = Buffer.alloc(0);
    let established = false;

    const timeout = setTimeout(() => socket.destroy(), 4000);

    socket.once('connect', () => {
      socket.write(packet(0, { v: 1, client_id: this.clientId }));
    });

    socket.on('data', chunk => {
      if (generation !== this.generation) return;

      buffer = Buffer.concat([buffer, chunk]);

      try {
        while (buffer.length >= 8) {
          const op = buffer.readUInt32LE(0);
          const length = buffer.readUInt32LE(4);

          if (length > 1048576) throw new Error('Trame IPC trop grande');
          if (buffer.length < length + 8) break;

          const raw = buffer.subarray(8, 8 + length);
          buffer = buffer.subarray(8 + length);
          const data = raw.length ? JSON.parse(raw.toString('utf8')) : {};

          if (op === 3) {
            socket.write(packet(4, data));
          } else if (op === 2) {
            this.message = data.message || 'Discord a fermé la connexion';
            socket.destroy();
          } else if (op === 1 && data.evt === 'READY') {
            clearTimeout(timeout);
            established = true;
            this.ready = true;
            this.message = '';
            this.last = null;
            this.lastKey = '';
            this.lastSent = 0;
            this.emit('status');
            this.flush();
          } else if (data.evt === 'ERROR') {
            this.message = data.data?.message || 'Erreur Discord IPC';
            this.emit('status');
          } else if (data.cmd === 'SET_ACTIVITY') {
            this.message = '';
            this.emit('status');
          }
        }
      } catch (error) {
        this.message = error.message;
        socket.destroy();
      }
    });

    socket.on('error', () => {});

    socket.once('close', () => {
      clearTimeout(timeout);
      if (generation !== this.generation || this.closed) return;

      this.ready = false;
      this.socket = null;
      this.emit('status');

      if (established) {
        this.retry = setTimeout(() => this.tryPipe(0, generation), 1500);
      } else {
        this.tryPipe(index + 1, generation);
      }
    });
  }

  set(activity, key = '', force = false) {
    this.desired = activity;
    this.desiredKey = key;
    this.pending ||= force;
    this.flush();
  }

  flush() {
    if (!this.ready || !this.socket?.writable) return;

    const needsUpdate = this.pending ||
      this.lastKey !== this.desiredKey ||
      changed(this.last, this.desired);

    if (!needsUpdate) return;

    const delay = 2000 - (Date.now() - this.lastSent);

    if (delay > 0 && this.desired !== null) {
      if (!this.flushTimer) {
        this.flushTimer = setTimeout(() => {
          this.flushTimer = null;
          this.flush();
        }, delay);
      }
      return;
    }

    clearTimeout(this.flushTimer);
    this.flushTimer = null;

    this.socket.write(packet(1, command(this.desired)));
    this.last = this.desired;
    this.lastKey = this.desiredKey;
    this.lastSent = Date.now();
    this.pending = false;
  }

  disconnect() {
    this.generation++;
    this.closed = true;
    clearTimeout(this.retry);
    clearTimeout(this.flushTimer);
    this.flushTimer = null;

    const socket = this.socket;

    if (socket) {
      if (this.ready && socket.writable) {
        socket.end(packet(1, command(null)));
        setTimeout(() => socket.destroy(), 500).unref();
      } else socket.destroy();
    }

    this.socket = null;
    this.ready = false;
    this.last = null;
    this.lastKey = '';
    this.emit('status');
  }
}

module.exports = { DiscordIPC, packet, command };
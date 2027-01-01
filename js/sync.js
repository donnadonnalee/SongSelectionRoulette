// Serverless WebRTC P2P real-time synchronization via Trystero (MQTT signaling)

const APP_ID = 'jazz-song-selection-roulette-v1';
const TRYSTERO_URLS = [
  'https://esm.sh/trystero@0.20.1/mqtt',
  'https://esm.sh/trystero/mqtt',
];

let trysteroModule = null;

async function loadTrystero() {
  if (trysteroModule) return trysteroModule;
  let lastError = null;
  for (const url of TRYSTERO_URLS) {
    try {
      trysteroModule = await import(url);
      if (trysteroModule && typeof trysteroModule.joinRoom === 'function') {
        return trysteroModule;
      }
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error('Failed to load WebRTC P2P library');
}

export function generateRoomId() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let id = '';
  const arr = new Uint8Array(6);
  crypto.getRandomValues(arr);
  for (const b of arr) {
    id += chars[b % chars.length];
  }
  return id;
}

export class P2PSyncManager {
  constructor({ onStatusChange, onRemoteState, onRemoteVote, onRemoteSetlist, getLocalState }) {
    this.onStatusChange = onStatusChange;
    this.onRemoteState = onRemoteState;
    this.onRemoteVote = onRemoteVote;
    this.onRemoteSetlist = onRemoteSetlist;
    this.getLocalState = getLocalState;

    this.room = null;
    this.roomId = null;
    this.sendStateAction = null;
    this.sendVoteAction = null;
    this.sendSetlistAction = null;
    this.peers = new Set();
  }

  get isConnected() {
    return Boolean(this.room);
  }

  get peerCount() {
    return this.peers.size;
  }

  async join(roomId) {
    const normalized = String(roomId || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '');

    if (!normalized) {
      throw new Error('有効なルームIDを入力してください');
    }

    this.leave();
    this.roomId = normalized;
    this.emitStatus('waiting', '接続中...');

    const { joinRoom } = await loadTrystero();
    const room = joinRoom({ appId: APP_ID }, normalized);
    this.room = room;

    const [sendState, getState] = room.makeAction('state');
    const [sendVote, getVote] = room.makeAction('vote');
    const [sendSetlist, getSetlist] = room.makeAction('setlist');
    this.sendStateAction = sendState;
    this.sendVoteAction = sendVote;
    this.sendSetlistAction = sendSetlist;

    room.onPeerJoin((peerId) => {
      this.peers.add(peerId);
      this.updateConnectedStatus();
      // Share current state with newly joined peer
      const current = this.getLocalState();
      if (current && current.updatedAt > 0) {
        setTimeout(() => {
          if (this.room === room && this.sendStateAction) {
            try {
              this.sendStateAction(current, peerId);
            } catch {
              // Ignore transient send errors on closing channels
            }
          }
        }, 250);
      }
    });

    room.onPeerLeave((peerId) => {
      this.peers.delete(peerId);
      this.updateConnectedStatus();
    });

    getState((payload, peerId) => {
      if (payload && typeof payload === 'object') {
        this.onRemoteState(payload, peerId);
      }
    });

    getVote((payload, peerId) => {
      if (payload && typeof payload === 'object' && this.onRemoteVote) {
        this.onRemoteVote(payload, peerId);
      }
    });

    getSetlist((payload, peerId) => {
      if (payload && typeof payload === 'object' && this.onRemoteSetlist) {
        this.onRemoteSetlist(payload, peerId);
      }
    });

    this.updateConnectedStatus();
    return normalized;
  }

  broadcast(state) {
    if (!this.room || !this.sendStateAction) return;
    try {
      this.sendStateAction(state);
    } catch {
      // Ignore if no peers are currently connected
    }
  }

  broadcastVote(votePayload) {
    if (!this.room || !this.sendVoteAction) return;
    try {
      this.sendVoteAction(votePayload);
    } catch {
      // Ignore if no peers are currently connected
    }
  }

  broadcastSetlist(setlistPayload) {
    if (!this.room || !this.sendSetlistAction) return;
    try {
      this.sendSetlistAction(setlistPayload);
    } catch {
      // Ignore if no peers are currently connected
    }
  }

  leave() {
    if (this.room) {
      try {
        this.room.leave();
      } catch {
        // Ignore cleanup errors
      }
    }
    this.room = null;
    this.roomId = null;
    this.sendStateAction = null;
    this.sendVoteAction = null;
    this.sendSetlistAction = null;
    this.peers.clear();
    this.emitStatus('offline', 'ローカルモード');
  }

  updateConnectedStatus() {
    if (!this.room) {
      this.emitStatus('offline', 'ローカルモード');
      return;
    }
    const total = this.peers.size + 1;
    if (this.peers.size === 0) {
      this.emitStatus('waiting', '待機中（相手を待っています）');
    } else {
      this.emitStatus('connected', `同期中（${total}人参加）`);
    }
  }

  emitStatus(level, text) {
    if (this.onStatusChange) {
      this.onStatusChange({
        level,
        text,
        roomId: this.roomId,
        peerCount: this.peers.size,
      });
    }
  }
}


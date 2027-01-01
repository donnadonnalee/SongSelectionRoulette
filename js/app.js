import { P2PSyncManager, generateRoomId } from './sync.js';

const DATASET_URL = './data/dataset.json';

const dom = {
  // Sync UI
  statusDot: document.getElementById('statusDot'),
  statusText: document.getElementById('statusText'),
  syncDisconnectedControls: document.getElementById('syncDisconnectedControls'),
  syncConnectedControls: document.getElementById('syncConnectedControls'),
  createRoomBtn: document.getElementById('createRoomBtn'),
  joinRoomInput: document.getElementById('joinRoomInput'),
  joinRoomBtn: document.getElementById('joinRoomBtn'),
  roomBadge: document.getElementById('roomBadge'),
  copyRoomUrlBtn: document.getElementById('copyRoomUrlBtn'),
  leaveRoomBtn: document.getElementById('leaveRoomBtn'),

  // Filter UI
  matchCounter: document.getElementById('matchCounter'),
  resetFiltersBtn: document.getElementById('resetFiltersBtn'),
  toggleFiltersBtn: document.getElementById('toggleFiltersBtn'),
  filterBody: document.getElementById('filterBody'),
  songBookChips: document.getElementById('songBookChips'),
  songBookLinks: document.getElementById('songBookLinks'),
  composer1: document.getElementById('composer1'),
  composer2: document.getElementById('composer2'),
  composer3: document.getElementById('composer3'),
  composer1Wiki: document.getElementById('composer1Wiki'),
  composer2Wiki: document.getElementById('composer2Wiki'),
  composer3Wiki: document.getElementById('composer3Wiki'),
  composerDatalist: document.getElementById('composerDatalist'),
  styleFrom: document.getElementById('styleFrom'),
  styleTo: document.getElementById('styleTo'),
  styleFromWiki: document.getElementById('styleFromWiki'),
  styleToWiki: document.getElementById('styleToWiki'),
  yearFrom: document.getElementById('yearFrom'),
  yearTo: document.getElementById('yearTo'),
  filmStageGroup: document.getElementById('filmStageGroup'),
  rankMax: document.getElementById('rankMax'),
  titleQuery: document.getElementById('titleQuery'),
  candidateCount: document.getElementById('candidateCount'),
  spinBtn: document.getElementById('spinBtn'),

  // Result UI
  resultMeta: document.getElementById('resultMeta'),
  copyResultUrlBtn: document.getElementById('copyResultUrlBtn'),
  copyTextBtn: document.getElementById('copyTextBtn'),
  emptyState: document.getElementById('emptyState'),
  resultTableWrap: document.getElementById('resultTableWrap'),
  resultTbody: document.getElementById('resultTbody'),
  toastContainer: document.getElementById('toastContainer'),
};

let dataset = null;
let songById = new Map();
let filterDebounceTimer = null;

function getOrCreateClientId() {
  const key = 'song_roulette_client_id';
  try {
    let id = sessionStorage.getItem(key);
    if (!id) {
      id = `u_${Math.random().toString(36).slice(2, 10)}`;
      sessionStorage.setItem(key, id);
    }
    return id;
  } catch {
    return `u_${Math.random().toString(36).slice(2, 10)}`;
  }
}

function createRoundId() {
  return `r_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

const myClientId = getOrCreateClientId();

function createDefaultFilters() {
  return {
    songBooks: [],
    composers: ['', '', ''],
    styleFrom: '',
    styleTo: '',
    yearFrom: '',
    yearTo: '',
    filmStage: '',
    rankMax: '',
    titleQuery: '',
    candidateCount: 5,
  };
}

let appState = {
  updatedAt: 0,
  action: 'init',
  filters: createDefaultFilters(),
  result: null, // { timestamp, songIds: number[], matchedCount: number }
};

const syncManager = new P2PSyncManager({
  onStatusChange: ({ level, text, roomId }) => {
    dom.statusDot.className = `status-dot ${level}`;
    dom.statusText.textContent = text;
    if (roomId) {
      dom.syncDisconnectedControls.classList.add('hidden');
      dom.syncConnectedControls.classList.remove('hidden');
      dom.roomBadge.textContent = `Room: ${roomId}`;
    } else {
      dom.syncDisconnectedControls.classList.remove('hidden');
      dom.syncConnectedControls.classList.add('hidden');
    }
  },
  onRemoteState: (remoteState) => {
    if (!remoteState || typeof remoteState.updatedAt !== 'number') return;
    if (remoteState.updatedAt <= appState.updatedAt) return;

    const prevResult = appState.result;
    let nextResult = remoteState.result || null;
    if (
      nextResult &&
      prevResult &&
      prevResult.roundId &&
      nextResult.roundId === prevResult.roundId
    ) {
      nextResult = {
        ...nextResult,
        votes: { ...(prevResult.votes || {}), ...(nextResult.votes || {}) },
      };
    }

    appState = {
      updatedAt: remoteState.updatedAt,
      action: remoteState.action || 'sync',
      filters: { ...createDefaultFilters(), ...(remoteState.filters || {}) },
      result: nextResult,
    };

    applyFiltersToUI(appState.filters);
    updateMatchCounter();
    renderResult(remoteState.action === 'spin' || remoteState.action === 'reroll-song');

    if (remoteState.action === 'spin') {
      showToast('🎲 メンバーがルーレットを回しました！');
    } else if (remoteState.action === 'reroll-song') {
      showToast('🔄 メンバーが候補曲を1曲引き直しました');
    } else if (remoteState.action === 'filter') {
      showToast('🎛️ 絞り込み条件が同期されました');
    }
  },
  onRemoteVote: (votePayload) => {
    if (!appState.result || !votePayload) return;
    const { roundId, clientId, songId } = votePayload;
    if (!clientId || roundId !== appState.result.roundId) return;

    const votes = { ...(appState.result.votes || {}) };
    if (songId === null || songId === undefined) {
      delete votes[clientId];
    } else {
      votes[clientId] = songId;
    }
    appState.result = { ...appState.result, votes };
    renderResult(false);
  },
  getLocalState: () => appState,
});

// Utilities
function showToast(message) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  dom.toastContainer.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 3000);
}

async function copyToClipboard(text, successMessage) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(successMessage);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    showToast(successMessage);
  }
}

function formatDateTime(isoString) {
  try {
    const d = new Date(isoString);
    return d.toLocaleString('ja-JP', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return isoString;
  }
}

function updateWikiLink(anchorEl, query) {
  const trimmed = (query || '').trim();
  if (trimmed) {
    anchorEl.href = `https://wikipedia.org/wiki/${encodeURIComponent(trimmed)}`;
    anchorEl.classList.remove('hidden');
  } else {
    anchorEl.classList.add('hidden');
  }
}

function updateUrlQuery(paramsToSet, paramsToDelete = []) {
  const url = new URL(window.location.href);
  for (const key of paramsToDelete) {
    url.searchParams.delete(key);
  }
  for (const [k, v] of Object.entries(paramsToSet)) {
    if (v === null || v === undefined || v === '') {
      url.searchParams.delete(k);
    } else {
      url.searchParams.set(k, String(v));
    }
  }
  window.history.replaceState({}, '', url.toString());
}

// Filtering
function getFilteredSongs(filters = appState.filters) {
  if (!dataset) return [];
  const books = filters.songBooks || [];
  const composers = (filters.composers || [])
    .map((c) => c.trim().toLowerCase())
    .filter(Boolean);
  const yearFrom = filters.yearFrom !== '' ? Number(filters.yearFrom) : null;
  const yearTo = filters.yearTo !== '' ? Number(filters.yearTo) : null;
  const filmStage = filters.filmStage || '';
  const rankMax = filters.rankMax !== '' ? Number(filters.rankMax) : null;
  const titleQuery = (filters.titleQuery || '').trim().toLowerCase();

  return dataset.songs.filter((song) => {
    if (books.length > 0 && !books.includes(song.book)) {
      return false;
    }
    if (composers.length > 0) {
      const sc = (song.composer || '').toLowerCase();
      const matched = composers.some((c) => sc === c || sc.includes(c));
      if (!matched) return false;
    }
    if (yearFrom !== null && !Number.isNaN(yearFrom)) {
      if (song.year === null || song.year < yearFrom) return false;
    }
    if (yearTo !== null && !Number.isNaN(yearTo)) {
      if (song.year === null || song.year > yearTo) return false;
    }
    if (filmStage && song.filmStage !== filmStage) {
      return false;
    }
    if (rankMax !== null && !Number.isNaN(rankMax)) {
      if (song.rank === null || song.rank > rankMax) return false;
    }
    if (titleQuery) {
      const inTitle = (song.title || '').toLowerCase().includes(titleQuery);
      const inJp = (song.jpTitle || '').toLowerCase().includes(titleQuery);
      if (!inTitle && !inJp) return false;
    }
    return true;
  });
}

function updateMatchCounter() {
  if (!dataset) return;
  const matched = getFilteredSongs();
  const total = dataset.songs.length;
  dom.matchCounter.textContent = `一致: ${matched.length.toLocaleString()} 曲 / 全 ${total.toLocaleString()} 曲`;
  dom.spinBtn.disabled = matched.length === 0;
}

function updateSongBookLinks() {
  dom.songBookLinks.innerHTML = '';
  if (!dataset) return;
  const seenUrls = new Set();
  for (const book of appState.filters.songBooks) {
    const url = dataset.bookUrls[book];
    if (url && !seenUrls.has(`${book}:${url}`)) {
      seenUrls.add(`${book}:${url}`);
      const a = document.createElement('a');
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = `📘 ${book} 検索`;
      dom.songBookLinks.appendChild(a);
    }
  }
}

// Random helpers
function pickRandomItems(list, count) {
  const copy = list.slice();
  const n = Math.min(count, copy.length);
  for (let i = 0; i < n; i++) {
    const j = i + Math.floor(Math.random() * (copy.length - i));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, n);
}

// State sync & updates
function commitLocalState(action, broadcastNow = true) {
  appState.updatedAt = Date.now();
  appState.action = action;
  if (broadcastNow && syncManager.isConnected) {
    syncManager.broadcast(appState);
  }
}

function scheduleFilterBroadcast() {
  clearTimeout(filterDebounceTimer);
  filterDebounceTimer = setTimeout(() => {
    commitLocalState('filter', true);
  }, 300);
}

function readFiltersFromUI() {
  const selectedBooks = Array.from(
    dom.songBookChips.querySelectorAll('.chip.selected')
  ).map((btn) => btn.dataset.book);

  const activeFilmBtn = dom.filmStageGroup.querySelector('.seg-btn.active');

  appState.filters = {
    songBooks: selectedBooks,
    composers: [
      dom.composer1.value.trim(),
      dom.composer2.value.trim(),
      dom.composer3.value.trim(),
    ],
    styleFrom: dom.styleFrom.value,
    styleTo: dom.styleTo.value,
    yearFrom: dom.yearFrom.value.trim(),
    yearTo: dom.yearTo.value.trim(),
    filmStage: activeFilmBtn ? activeFilmBtn.dataset.value : '',
    rankMax: dom.rankMax.value.trim(),
    titleQuery: dom.titleQuery.value,
    candidateCount: Number(dom.candidateCount.value) || 5,
  };
}

function applyFiltersToUI(filters) {
  const selectedSet = new Set(filters.songBooks || []);
  dom.songBookChips.querySelectorAll('.chip').forEach((btn) => {
    btn.classList.toggle('selected', selectedSet.has(btn.dataset.book));
  });
  updateSongBookLinks();

  const composers = filters.composers || ['', '', ''];
  dom.composer1.value = composers[0] || '';
  dom.composer2.value = composers[1] || '';
  dom.composer3.value = composers[2] || '';
  updateWikiLink(dom.composer1Wiki, dom.composer1.value);
  updateWikiLink(dom.composer2Wiki, dom.composer2.value);
  updateWikiLink(dom.composer3Wiki, dom.composer3.value);

  dom.styleFrom.value = filters.styleFrom || '';
  dom.styleTo.value = filters.styleTo || '';
  updateWikiLink(dom.styleFromWiki, dom.styleFrom.value);
  updateWikiLink(dom.styleToWiki, dom.styleTo.value);

  dom.yearFrom.value = filters.yearFrom ?? '';
  dom.yearTo.value = filters.yearTo ?? '';

  dom.filmStageGroup.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.value === (filters.filmStage || ''));
  });

  dom.rankMax.value = filters.rankMax ?? '';
  dom.titleQuery.value = filters.titleQuery ?? '';
  dom.candidateCount.value = String(filters.candidateCount || 5);
}

// Rendering Results
function renderResult(flash = false) {
  const res = appState.result;
  if (!res || !Array.isArray(res.songIds) || res.songIds.length === 0) {
    dom.emptyState.classList.remove('hidden');
    dom.resultTableWrap.classList.add('hidden');
    dom.copyResultUrlBtn.disabled = true;
    dom.copyTextBtn.disabled = true;
    dom.resultMeta.textContent = 'まだ抽選されていません';
    return;
  }

  dom.emptyState.classList.add('hidden');
  dom.resultTableWrap.classList.remove('hidden');
  dom.copyResultUrlBtn.disabled = false;
  dom.copyTextBtn.disabled = false;

  const matchedText =
    typeof res.matchedCount === 'number'
      ? `（対象 ${res.matchedCount.toLocaleString()} 曲から抽出）`
      : '';
  dom.resultMeta.textContent = `${formatDateTime(res.timestamp)} ${matchedText}`;

  // Tally votes
  const votes = res.votes || {};
  const voteCounts = new Map();
  let maxVotes = 0;
  for (const votedSongId of Object.values(votes)) {
    const next = (voteCounts.get(votedSongId) || 0) + 1;
    voteCounts.set(votedSongId, next);
    if (next > maxVotes) maxVotes = next;
  }
  const myVotedSongId = votes[myClientId] ?? null;

  // Table rows
  dom.resultTbody.innerHTML = '';
  const circled = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'];

  res.songIds.forEach((id, index) => {
    const song = songById.get(id);
    if (!song) return;

    const count = voteCounts.get(id) || 0;
    const isLeading = maxVotes > 0 && count === maxVotes;
    const isMyVote = myVotedSongId === id;

    const tr = document.createElement('tr');
    if (flash) tr.classList.add('row-flash');
    if (isLeading) tr.classList.add('row-leading');

    const sheetUrl = `https://www.google.com/search?q=${encodeURIComponent(`${song.title} sheet`)}&tbm=isch`;
    const videoUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(song.title)}`;

    const pageCellContent =
      song.book === 'ジャズスタンダード名曲557'
        ? `<a href="http://www.jazzstandard.info/" target="_blank" rel="noopener noreferrer">Web site</a>`
        : escapeHtml(song.page || '-');

    const rankHtml =
      song.rank !== null
        ? `<span class="rank-pill">#${song.rank}</span>`
        : `<span class="rank-none">---</span>`;

    const composerCellHtml = song.composer
      ? `<button type="button" class="composer-pick-btn" data-composer="${escapeHtml(song.composer)}" title="クリックして Composer にセット">${escapeHtml(song.composer)}</button>`
      : '-';

    const crownHtml = isLeading ? `<span class="crown-badge" title="最多得票">👑</span>` : '';

    tr.innerHTML = `
      <td data-label="候補"><span class="idx-badge">${circled[index] || index + 1}</span></td>
      <td data-label="Song Name">
        <div>
          <div class="song-title-main">${crownHtml}${escapeHtml(song.title)}</div>
          ${song.jpTitle ? `<div class="song-title-jp">${escapeHtml(song.jpTitle)}</div>` : ''}
        </div>
      </td>
      <td data-label="Song Book"><span class="book-tag">${escapeHtml(song.book)}</span></td>
      <td data-label="Page">${pageCellContent}</td>
      <td data-label="年">${escapeHtml(song.yearRaw || '-')}</td>
      <td data-label="Composer">${composerCellHtml}</td>
      <td data-label="備考">${escapeHtml(song.note || '-')}</td>
      <td data-label="Rank">${rankHtml}</td>
      <td data-label="投票">
        <button type="button" class="vote-btn${isMyVote ? ' voted' : ''}" data-song-id="${id}" title="${isMyVote ? 'クリックして投票を取り消す' : 'この曲に投票する（1人1票）'}">
          <span>👍</span><span>${count}</span>
        </button>
      </td>
      <td data-label="検索 / 操作">
        <div class="action-group">
          <a class="icon-btn" href="${sheetUrl}" target="_blank" rel="noopener noreferrer" title="楽譜検索 (Google画像)">🔎</a>
          <a class="icon-btn" href="${videoUrl}" target="_blank" rel="noopener noreferrer" title="動画検索 (YouTube)">🎥</a>
          <button type="button" class="icon-btn reroll-single-btn" data-index="${index}" title="この1曲だけ引き直す">🔄</button>
        </div>
      </td>
    `;
    dom.resultTbody.appendChild(tr);
  });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Actions
function spinRoulette() {
  readFiltersFromUI();
  const matched = getFilteredSongs();
  if (matched.length === 0) {
    showToast('条件に一致する曲がありません');
    return;
  }

  const picked = pickRandomItems(matched, appState.filters.candidateCount);

  appState.result = {
    roundId: createRoundId(),
    timestamp: new Date().toISOString(),
    songIds: picked.map((s) => s.id),
    matchedCount: matched.length,
    votes: {},
  };

  commitLocalState('spin', true);
  renderResult(true);
}

function rerollSingleSong(slotIndex) {
  if (!appState.result || !Array.isArray(appState.result.songIds)) return;
  readFiltersFromUI();
  const matched = getFilteredSongs();
  const existingSet = new Set(appState.result.songIds);
  const candidates = matched.filter((s) => !existingSet.has(s.id));

  if (candidates.length === 0) {
    showToast('他に引き直せる候補曲がありません');
    return;
  }

  const oldSongId = appState.result.songIds[slotIndex];
  const nextSong = candidates[Math.floor(Math.random() * candidates.length)];
  const nextIds = appState.result.songIds.slice();
  nextIds[slotIndex] = nextSong.id;

  // Clear votes only for the replaced song
  const nextVotes = {};
  for (const [cid, sid] of Object.entries(appState.result.votes || {})) {
    if (sid !== oldSongId) {
      nextVotes[cid] = sid;
    }
  }

  appState.result = {
    ...appState.result,
    roundId: appState.result.roundId || createRoundId(),
    timestamp: new Date().toISOString(),
    songIds: nextIds,
    matchedCount: matched.length,
    votes: nextVotes,
  };

  commitLocalState('reroll-song', true);
  renderResult(true);
}

function toggleVote(songId) {
  if (!appState.result) return;
  if (!appState.result.roundId) {
    appState.result.roundId = createRoundId();
  }
  const votes = { ...(appState.result.votes || {}) };
  const currentVote = votes[myClientId] ?? null;
  const nextSongId = currentVote === songId ? null : songId;

  if (nextSongId === null) {
    delete votes[myClientId];
  } else {
    votes[myClientId] = nextSongId;
  }

  appState.result = { ...appState.result, votes };
  renderResult(false);

  if (syncManager.isConnected) {
    syncManager.broadcastVote({
      roundId: appState.result.roundId,
      clientId: myClientId,
      songId: nextSongId,
    });
  }
}

function setComposerFromResult(composerName) {
  const name = (composerName || '').trim();
  if (!name) return;

  readFiltersFromUI();
  const current = appState.filters.composers.slice();

  // Check if already present
  if (current.some((c) => c.toLowerCase() === name.toLowerCase())) {
    showToast(`「${name}」はすでに Composer に設定されています`);
    return;
  }

  // Put in first empty slot, or replace slot 1 if all 3 are full
  const emptyIdx = current.findIndex((c) => !c);
  const targetIdx = emptyIdx !== -1 ? emptyIdx : 0;
  current[targetIdx] = name;

  appState.filters.composers = current;
  applyFiltersToUI(appState.filters);
  updateMatchCounter();
  commitLocalState('filter', true);
  showToast(`Composer ${targetIdx + 1} に「${name}」をセットしました`);
}

function buildResultShareUrl() {
  const url = new URL(window.location.href);
  url.searchParams.delete('room');
  url.searchParams.delete('rf');
  if (appState.result && appState.result.songIds.length > 0) {
    url.searchParams.set('picks', appState.result.songIds.join(','));
  }
  return url.toString();
}

function buildResultText() {
  if (!appState.result) return '';
  const lines = ['🎷 選曲ルーレット 抽選結果'];
  appState.result.songIds.forEach((id, idx) => {
    const s = songById.get(id);
    if (!s) return;
    const parts = [
      `${idx + 1}. ${s.title}${s.jpTitle ? ` (${s.jpTitle})` : ''}`,
      `[${s.book}${s.page ? ` p.${s.page}` : ''}]`,
      s.composer ? `- ${s.composer}` : '',
      s.yearRaw ? `(${s.yearRaw})` : '',
    ].filter(Boolean);
    lines.push(parts.join(' '));
  });
  return lines.join('\n');
}

// Room Controls
async function connectRoom(roomId, autoCopy = false) {
  try {
    const joinedId = await syncManager.join(roomId);
    updateUrlQuery({ room: joinedId }, ['picks', 'rf']);
    const shareUrl = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(joinedId)}`;
    if (autoCopy) {
      await copyToClipboard(shareUrl, `同期ルーム「${joinedId}」を作成し、URLをコピーしました！`);
    } else {
      showToast(`同期ルーム「${joinedId}」に参加しました`);
    }
  } catch (err) {
    dom.statusDot.className = 'status-dot error';
    dom.statusText.textContent = '同期接続エラー';
    showToast(`接続できませんでした: ${err.message}`);
  }
}

// Initialization
function populateDatasetControls() {
  // Song Book chips
  dom.songBookChips.innerHTML = '';
  for (const book of dataset.songBooks) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip';
    btn.dataset.book = book;
    btn.textContent = book;
    btn.addEventListener('click', () => {
      btn.classList.toggle('selected');
      readFiltersFromUI();
      updateSongBookLinks();
      updateMatchCounter();
      scheduleFilterBroadcast();
    });
    dom.songBookChips.appendChild(btn);
  }

  // Composer datalist
  const frag = document.createDocumentFragment();
  for (const c of dataset.composers) {
    const opt = document.createElement('option');
    opt.value = c;
    frag.appendChild(opt);
  }
  dom.composerDatalist.appendChild(frag);

  // Style dropdowns
  for (const st of dataset.styles) {
    const label = `${st.name} (${st.start}～${st.end})`;
    const opt1 = document.createElement('option');
    opt1.value = st.name;
    opt1.textContent = label;
    dom.styleFrom.appendChild(opt1);

    const opt2 = document.createElement('option');
    opt2.value = st.name;
    opt2.textContent = label;
    dom.styleTo.appendChild(opt2);
  }
}

function bindEvents() {
  // Composer inputs
  [
    [dom.composer1, dom.composer1Wiki],
    [dom.composer2, dom.composer2Wiki],
    [dom.composer3, dom.composer3Wiki],
  ].forEach(([input, link]) => {
    input.addEventListener('input', () => {
      updateWikiLink(link, input.value);
      readFiltersFromUI();
      updateMatchCounter();
      scheduleFilterBroadcast();
    });
  });

  // Style era presets -> auto-fill yearFrom / yearTo
  dom.styleFrom.addEventListener('change', () => {
    const st = dataset.styles.find((s) => s.name === dom.styleFrom.value);
    dom.yearFrom.value = st ? String(st.start) : '';
    updateWikiLink(dom.styleFromWiki, dom.styleFrom.value);
    readFiltersFromUI();
    updateMatchCounter();
    scheduleFilterBroadcast();
  });

  dom.styleTo.addEventListener('change', () => {
    const st = dataset.styles.find((s) => s.name === dom.styleTo.value);
    dom.yearTo.value = st ? String(st.end) : '';
    updateWikiLink(dom.styleToWiki, dom.styleTo.value);
    readFiltersFromUI();
    updateMatchCounter();
    scheduleFilterBroadcast();
  });

  // Year / Rank / Title / Options
  [dom.yearFrom, dom.yearTo, dom.rankMax, dom.titleQuery].forEach((el) => {
    el.addEventListener('input', () => {
      readFiltersFromUI();
      updateMatchCounter();
      scheduleFilterBroadcast();
    });
  });

  dom.candidateCount.addEventListener('change', () => {
    readFiltersFromUI();
    scheduleFilterBroadcast();
  });

  // Film / Stage segmented buttons
  dom.filmStageGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    dom.filmStageGroup.querySelectorAll('.seg-btn').forEach((b) => {
      b.classList.toggle('active', b === btn);
    });
    readFiltersFromUI();
    updateMatchCounter();
    scheduleFilterBroadcast();
  });

  // Reset & collapse filters
  dom.resetFiltersBtn.addEventListener('click', () => {
    appState.filters = createDefaultFilters();
    applyFiltersToUI(appState.filters);
    updateMatchCounter();
    commitLocalState('filter', true);
    showToast('絞り込み条件をリセットしました');
  });

  dom.toggleFiltersBtn.addEventListener('click', () => {
    const collapsed = dom.filterBody.classList.toggle('hidden');
    dom.toggleFiltersBtn.textContent = collapsed ? '条件を開く' : '折りたたむ';
    dom.toggleFiltersBtn.setAttribute('aria-expanded', String(!collapsed));
  });

  // Spin & reroll / composer click
  dom.spinBtn.addEventListener('click', spinRoulette);

  dom.resultTbody.addEventListener('click', (e) => {
    const voteBtn = e.target.closest('.vote-btn');
    if (voteBtn) {
      const songId = Number(voteBtn.dataset.songId);
      if (!Number.isNaN(songId)) {
        toggleVote(songId);
      }
      return;
    }

    const composerBtn = e.target.closest('.composer-pick-btn');
    if (composerBtn) {
      setComposerFromResult(composerBtn.dataset.composer);
      return;
    }

    const rerollBtn = e.target.closest('.reroll-single-btn');
    if (rerollBtn) {
      const index = Number(rerollBtn.dataset.index);
      if (!Number.isNaN(index)) {
        rerollSingleSong(index);
      }
    }
  });

  // Copy result URL & text
  dom.copyResultUrlBtn.addEventListener('click', () => {
    copyToClipboard(buildResultShareUrl(), '📋 結果URLをコピーしました！');
  });

  dom.copyTextBtn.addEventListener('click', () => {
    copyToClipboard(buildResultText(), '📝 抽選結果をテキストでコピーしました！');
  });

  // Sync Room controls
  dom.createRoomBtn.addEventListener('click', () => {
    const newId = generateRoomId();
    connectRoom(newId, true);
  });

  dom.joinRoomBtn.addEventListener('click', () => {
    const id = dom.joinRoomInput.value.trim();
    if (!id) {
      showToast('ルームIDを入力してください');
      return;
    }
    connectRoom(id, false);
  });

  dom.joinRoomInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      dom.joinRoomBtn.click();
    }
  });

  dom.copyRoomUrlBtn.addEventListener('click', () => {
    if (!syncManager.roomId) return;
    const shareUrl = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(syncManager.roomId)}`;
    copyToClipboard(shareUrl, '🔗 同期ルームURLをコピーしました！');
  });

  dom.leaveRoomBtn.addEventListener('click', () => {
    syncManager.leave();
    updateUrlQuery({}, ['room']);
    showToast('同期ルームから退出しました');
  });
}

async function init() {
  try {
    const res = await fetch(DATASET_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    dataset = await res.json();

    songById = new Map(dataset.songs.map((s) => [s.id, s]));

    populateDatasetControls();
    bindEvents();
    applyFiltersToUI(appState.filters);
    updateMatchCounter();

    // Restore from URL parameters (?picks=... or ?room=...)
    const params = new URLSearchParams(window.location.search);
    const picksParam = params.get('picks');
    if (picksParam) {
      const ids = picksParam
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => songById.has(n));
      if (ids.length > 0) {
        appState.result = {
          roundId: createRoundId(),
          timestamp: new Date().toISOString(),
          songIds: ids,
          matchedCount: null,
          votes: {},
        };
        appState.updatedAt = Date.now();
        renderResult(false);
        showToast('共有された抽選結果を表示しました');
      }
    }

    const roomParam = params.get('room');
    if (roomParam) {
      connectRoom(roomParam, false);
    }
  } catch (err) {
    dom.matchCounter.textContent = 'データ読み込みエラー';
    showToast(`曲データの読み込みに失敗しました: ${err.message}`);
    console.error(err);
  }
}

init();


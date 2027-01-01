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
  composerSlot1: document.getElementById('composerSlot1'),
  composerSlot2: document.getElementById('composerSlot2'),
  composerSlot3: document.getElementById('composerSlot3'),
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
  excludeSetlistLabel: document.getElementById('excludeSetlistLabel'),
  excludeSetlist: document.getElementById('excludeSetlist'),
  spinBtn: document.getElementById('spinBtn'),

  // Result UI
  resultMeta: document.getElementById('resultMeta'),
  copyResultUrlBtn: document.getElementById('copyResultUrlBtn'),
  copyTextBtn: document.getElementById('copyTextBtn'),
  resultGuide: document.getElementById('resultGuide'),
  resultRoomHint: document.getElementById('resultRoomHint'),
  emptyState: document.getElementById('emptyState'),
  resultList: document.getElementById('resultList'),
  songPopover: document.getElementById('songPopover'),

  // FAB & Drawer UI
  setlistFab: document.getElementById('setlistFab'),
  fabCount: document.getElementById('fabCount'),
  fabUnread: document.getElementById('fabUnread'),
  drawerBackdrop: document.getElementById('drawerBackdrop'),
  setlistDrawer: document.getElementById('setlistDrawer'),
  closeDrawerBtn: document.getElementById('closeDrawerBtn'),
  setlistMeta: document.getElementById('setlistMeta'),
  copySetlistBtn: document.getElementById('copySetlistBtn'),
  clearSetlistBtn: document.getElementById('clearSetlistBtn'),
  requestForm: document.getElementById('requestForm'),
  reqTitle: document.getElementById('reqTitle'),
  reqMemo: document.getElementById('reqMemo'),
  reqUser: document.getElementById('reqUser'),
  songTitleDatalist: document.getElementById('songTitleDatalist'),
  setlistEmpty: document.getElementById('setlistEmpty'),
  setlistList: document.getElementById('setlistList'),

  // Confirm Modal UI
  confirmModalBackdrop: document.getElementById('confirmModalBackdrop'),
  confirmModalBody: document.getElementById('confirmModalBody'),
  confirmCancelBtn: document.getElementById('confirmCancelBtn'),
  confirmAddBtn: document.getElementById('confirmAddBtn'),

  toastContainer: document.getElementById('toastContainer'),
};

let dataset = null;
let songById = new Map();
let filterDebounceTimer = null;
let isDrawerOpen = false;
let unreadSetlistCount = 0;
let pendingAddSongId = null;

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

function createUid() {
  return `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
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
    excludeSetlist: true,
  };
}

let appState = {
  updatedAt: 0,
  action: 'init',
  filters: createDefaultFilters(),
  result: null, // { roundId, timestamp, songIds: number[], matchedCount: number, votes: {} }
  setlist: [], // [{ uid, songId, title, jpTitle, book, page, composer, memo, requester, source, played, addedAt }]
};

const syncManager = new P2PSyncManager({
  onStatusChange: ({ level, text, roomId }) => {
    dom.statusDot.className = `status-dot ${level}`;
    dom.statusText.textContent = text;
    const inRoom = Boolean(roomId);
    if (inRoom) {
      dom.syncDisconnectedControls.classList.add('hidden');
      dom.syncConnectedControls.classList.remove('hidden');
      dom.roomBadge.textContent = `Room: ${roomId}`;
    } else {
      dom.syncDisconnectedControls.classList.remove('hidden');
      dom.syncConnectedControls.classList.add('hidden');
      closeDrawer();
      closeConfirmModal();
      unreadSetlistCount = 0;
      updateFabBadge();
    }
    dom.setlistFab.classList.toggle('hidden', !inRoom);
    dom.excludeSetlistLabel.classList.toggle('hidden', !inRoom);
    dom.resultRoomHint.classList.toggle('hidden', !inRoom);
    if (dataset) {
      updateMatchCounter();
      renderResult(false);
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

    const prevSetlistLen = appState.setlist.length;
    const nextSetlist = Array.isArray(remoteState.setlist) ? remoteState.setlist : appState.setlist;

    appState = {
      updatedAt: remoteState.updatedAt,
      action: remoteState.action || 'sync',
      filters: { ...createDefaultFilters(), ...(remoteState.filters || {}) },
      result: nextResult,
      setlist: nextSetlist,
    };

    if (!isDrawerOpen && nextSetlist.length > prevSetlistLen) {
      unreadSetlistCount += nextSetlist.length - prevSetlistLen;
      pulseFab();
    }

    applyFiltersToUI(appState.filters);
    updateMatchCounter();
    renderResult(remoteState.action === 'spin' || remoteState.action === 'reroll-song');
    renderSetlist();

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
  onRemoteSetlist: (payload) => {
    if (!payload || !payload.type) return;
    applySetlistAction(payload, true);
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

function updateComposerSlotsVisibility() {
  const c1 = dom.composer1.value.trim();
  const c2 = dom.composer2.value.trim();
  const c3 = dom.composer3.value.trim();
  dom.composerSlot2.classList.toggle('hidden', !c1 && !c2 && !c3);
  dom.composerSlot3.classList.toggle('hidden', !c2 && !c3);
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

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSongInSetlist(songId, title) {
  const norm = (title || '').trim().toLowerCase();
  return appState.setlist.some(
    (item) =>
      (songId !== null && songId !== undefined && item.songId === songId) ||
      (norm && (item.title || '').trim().toLowerCase() === norm)
  );
}

// Drawer & FAB
function updateFabBadge() {
  const total = appState.setlist.length;
  dom.fabCount.textContent = String(total);
  if (unreadSetlistCount > 0 && !isDrawerOpen) {
    dom.fabUnread.textContent = `+${unreadSetlistCount}`;
    dom.fabUnread.classList.remove('hidden');
  } else {
    dom.fabUnread.classList.add('hidden');
  }
}

function pulseFab() {
  updateFabBadge();
  dom.setlistFab.classList.remove('fab-pulse');
  void dom.setlistFab.offsetWidth;
  dom.setlistFab.classList.add('fab-pulse');
}

function openDrawer() {
  isDrawerOpen = true;
  unreadSetlistCount = 0;
  updateFabBadge();
  dom.drawerBackdrop.classList.remove('hidden');
  dom.setlistDrawer.classList.remove('hidden');
}

function closeDrawer() {
  isDrawerOpen = false;
  dom.drawerBackdrop.classList.add('hidden');
  dom.setlistDrawer.classList.add('hidden');
}

// Confirm Modal
function openConfirmModal(song) {
  pendingAddSongId = song.id;
  dom.confirmModalBody.innerHTML = `
    <div class="modal-song-title">${escapeHtml(song.title)}</div>
    <div class="modal-song-meta">
      ${song.jpTitle ? `${escapeHtml(song.jpTitle)}<br>` : ''}
      ${escapeHtml(song.book)}${song.page ? ` p.${escapeHtml(song.page)}` : ''}
      ${song.composer ? ` / ${escapeHtml(song.composer)}` : ''}
    </div>
  `;
  dom.confirmModalBackdrop.classList.remove('hidden');
  dom.confirmAddBtn.focus();
}

function closeConfirmModal() {
  pendingAddSongId = null;
  dom.confirmModalBackdrop.classList.add('hidden');
}

// Hover Detail Popover
function showSongPopover(song, clientX, clientY) {
  if (!song) return;
  const rows = [
    ['Song Book', `${song.book}${song.page ? ` (p.${song.page})` : ''}`],
    ['Composer', song.composer || '-'],
    ['年', song.yearRaw || '-'],
    ['Ranking', song.rank !== null ? `#${song.rank}` : '---'],
  ];
  if (song.filmStage) {
    rows.push(['分類', song.filmStage]);
  }
  if (song.note) {
    rows.push(['備考', song.note]);
  }

  dom.songPopover.innerHTML = `
    <div class="popover-title">${escapeHtml(song.title)}</div>
    ${song.jpTitle ? `<div class="popover-jp">${escapeHtml(song.jpTitle)}</div>` : ''}
    <div class="popover-grid">
      ${rows.map(([k, v]) => `<span class="popover-key">${escapeHtml(k)}</span><span class="popover-val">${escapeHtml(v)}</span>`).join('')}
    </div>
  `;
  dom.songPopover.classList.remove('hidden');
  positionSongPopover(clientX, clientY);
}

function positionSongPopover(clientX, clientY) {
  if (dom.songPopover.classList.contains('hidden')) return;
  const pad = 16;
  const rect = dom.songPopover.getBoundingClientRect();
  let left = clientX + 18;
  let top = clientY + 18;

  if (left + rect.width + pad > window.innerWidth) {
    left = Math.max(pad, clientX - rect.width - 18);
  }
  if (top + rect.height + pad > window.innerHeight) {
    top = Math.max(pad, clientY - rect.height - 18);
  }

  dom.songPopover.style.left = `${left}px`;
  dom.songPopover.style.top = `${top}px`;
}

function hideSongPopover() {
  dom.songPopover.classList.add('hidden');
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
  const excludeSetlist = syncManager.isConnected && Boolean(filters.excludeSetlist);

  let excludedIds = null;
  let excludedTitles = null;
  if (excludeSetlist && appState.setlist.length > 0) {
    excludedIds = new Set();
    excludedTitles = new Set();
    for (const item of appState.setlist) {
      if (item.songId) excludedIds.add(item.songId);
      if (item.title) excludedTitles.add(item.title.trim().toLowerCase());
    }
  }

  return dataset.songs.filter((song) => {
    if (excludedIds) {
      if (excludedIds.has(song.id) || excludedTitles.has((song.title || '').trim().toLowerCase())) {
        return false;
      }
    }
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
    excludeSetlist: dom.excludeSetlist.checked,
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
  updateComposerSlotsVisibility();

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
  dom.excludeSetlist.checked = filters.excludeSetlist !== false;
}

// Rendering Results
function renderResult(flash = false) {
  hideSongPopover();
  const res = appState.result;
  if (!res || !Array.isArray(res.songIds) || res.songIds.length === 0) {
    dom.emptyState.classList.remove('hidden');
    dom.resultList.classList.add('hidden');
    dom.resultGuide.classList.add('hidden');
    dom.copyResultUrlBtn.disabled = true;
    dom.copyTextBtn.disabled = true;
    dom.resultMeta.textContent = 'まだ抽選されていません';
    return;
  }

  dom.emptyState.classList.add('hidden');
  dom.resultList.classList.remove('hidden');
  dom.resultGuide.classList.remove('hidden');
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

  dom.resultList.innerHTML = '';
  const circled = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'];
  const inRoom = syncManager.isConnected;

  res.songIds.forEach((id, index) => {
    const song = songById.get(id);
    if (!song) return;

    const count = voteCounts.get(id) || 0;
    const isLeading = maxVotes > 0 && count === maxVotes;
    const isMyVote = myVotedSongId === id;
    const alreadyInSetlist = inRoom && isSongInSetlist(id, song.title);

    const li = document.createElement('li');
    li.className = 'result-item';
    li.dataset.songId = String(id);
    if (flash) li.classList.add('row-flash');
    if (isLeading) li.classList.add('row-leading');

    const sheetUrl = `https://www.google.com/search?q=${encodeURIComponent(`${song.title} sheet`)}&tbm=isch`;
    const videoUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(song.title)}`;

    const bookInfoHtml =
      song.book === 'ジャズスタンダード名曲557'
        ? `<a class="book-tag" href="http://www.jazzstandard.info/" target="_blank" rel="noopener noreferrer">${escapeHtml(song.book)}</a>`
        : `<span class="book-tag">${escapeHtml(song.book)}${song.page ? ` p.${escapeHtml(song.page)}` : ''}</span>`;

    const composerHtml = song.composer
      ? `<button type="button" class="composer-pick-btn" data-composer="${escapeHtml(song.composer)}" title="クリックして Composer にセット">${escapeHtml(song.composer)}</button>`
      : '';

    const crownHtml = isLeading ? `<span class="crown-badge" title="最多得票">👑</span>` : '';
    const inSetlistPill = alreadyInSetlist ? `<span class="in-setlist-pill">✔ セトリ済</span>` : '';

    li.innerHTML = `
      <div class="result-item-left">
        <span class="idx-badge">${circled[index] || index + 1}</span>
        <div class="song-main-block">
          <div class="song-title-line">
            ${crownHtml}
            <button type="button" class="song-title-trigger${inRoom ? ' clickable' : ''}" data-song-id="${id}" title="${inRoom ? 'クリックしてセットリストに追加' : ''}">${escapeHtml(song.title)}</button>
            ${inSetlistPill}
          </div>
          <div class="song-sub-line">
            ${bookInfoHtml}
            ${composerHtml}
          </div>
        </div>
      </div>
      <div class="result-item-right">
        <button type="button" class="vote-btn${isMyVote ? ' voted' : ''}" data-song-id="${id}" title="${isMyVote ? 'クリックして投票を取り消す' : 'この曲に投票する（1人1票）'}">
          <span>👍</span><span>${count}</span>
        </button>
        <div class="action-group">
          <a class="icon-btn" href="${sheetUrl}" target="_blank" rel="noopener noreferrer" title="楽譜検索 (Google画像)">🔎</a>
          <a class="icon-btn" href="${videoUrl}" target="_blank" rel="noopener noreferrer" title="動画検索 (YouTube)">🎥</a>
          <button type="button" class="icon-btn reroll-single-btn" data-index="${index}" title="この1曲だけ引き直す">🔄</button>
        </div>
      </div>
    `;
    dom.resultList.appendChild(li);
  });
}

// Rendering Setlist
function renderSetlist() {
  const list = appState.setlist || [];
  const playedCount = list.filter((item) => item.played).length;
  const remaining = list.length - playedCount;

  dom.setlistMeta.textContent =
    list.length === 0
      ? '0 曲'
      : `未演奏 ${remaining} / 演奏済 ${playedCount}（計 ${list.length} 曲）`;

  dom.copySetlistBtn.disabled = list.length === 0;
  dom.clearSetlistBtn.disabled = list.length === 0;
  updateFabBadge();

  if (list.length === 0) {
    dom.setlistEmpty.classList.remove('hidden');
    dom.setlistList.classList.add('hidden');
    dom.setlistList.innerHTML = '';
    return;
  }

  dom.setlistEmpty.classList.add('hidden');
  dom.setlistList.classList.remove('hidden');
  dom.setlistList.innerHTML = '';

  list.forEach((item, index) => {
    const li = document.createElement('li');
    li.className = `setlist-item${item.played ? ' played' : ''}`;

    const sheetUrl = `https://www.google.com/search?q=${encodeURIComponent(`${item.title} sheet`)}&tbm=isch`;
    const videoUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(item.title)}`;

    const sourceLabel = item.source === 'request'
      ? `📩 ${item.requester ? item.requester : 'リクエスト'}`
      : '🎲 ルーレット';

    const metaParts = [];
    if (item.book) {
      metaParts.push(`<span>${escapeHtml(item.book)}${item.page ? ` p.${escapeHtml(item.page)}` : ''}</span>`);
    }
    if (item.composer) {
      metaParts.push(`<span>${escapeHtml(item.composer)}</span>`);
    }
    if (item.memo) {
      metaParts.push(`<span class="setlist-memo">📝 ${escapeHtml(item.memo)}</span>`);
    }

    li.innerHTML = `
      <div class="setlist-item-main">
        <button type="button" class="setlist-check-btn" data-action="toggle-played" data-uid="${escapeHtml(item.uid)}" title="${item.played ? '未演奏に戻す' : '演奏済みにする'}">${item.played ? '✔' : ''}</button>
        <div class="setlist-info">
          <div class="setlist-title-row">
            <span class="setlist-order">#${index + 1}</span>
            <span class="setlist-title">${escapeHtml(item.title)}${item.jpTitle ? ` <small style="color:var(--text-muted);font-weight:400;">(${escapeHtml(item.jpTitle)})</small>` : ''}</span>
            <span class="source-tag${item.source === 'request' ? ' request' : ''}">${escapeHtml(sourceLabel)}</span>
          </div>
          ${metaParts.length > 0 ? `<div class="setlist-sub">${metaParts.join('<span>・</span>')}</div>` : ''}
        </div>
      </div>
      <div class="setlist-actions">
        <button type="button" class="icon-btn" data-action="move-up" data-uid="${escapeHtml(item.uid)}" title="上へ移動" ${index === 0 ? 'disabled' : ''}>↑</button>
        <button type="button" class="icon-btn" data-action="move-down" data-uid="${escapeHtml(item.uid)}" title="下へ移動" ${index === list.length - 1 ? 'disabled' : ''}>↓</button>
        <a class="icon-btn" href="${sheetUrl}" target="_blank" rel="noopener noreferrer" title="楽譜検索 (Google画像)">🔎</a>
        <a class="icon-btn" href="${videoUrl}" target="_blank" rel="noopener noreferrer" title="動画検索 (YouTube)">🎥</a>
        <button type="button" class="icon-btn icon-btn-danger" data-action="remove" data-uid="${escapeHtml(item.uid)}" title="セットリストから削除">✕</button>
      </div>
    `;
    dom.setlistList.appendChild(li);
  });
}

function applySetlistAction(payload, isRemote = false) {
  const list = appState.setlist.slice();

  if (payload.type === 'add' && payload.item) {
    if (list.some((x) => x.uid === payload.item.uid)) return;
    list.push(payload.item);
    appState.setlist = list;
    if (isRemote) {
      if (!isDrawerOpen) {
        unreadSetlistCount += 1;
        pulseFab();
      }
      const prefix = payload.item.source === 'request' ? '📩 リクエスト' : '🎼 セトリ追加';
      const by = payload.item.requester ? ` (${payload.item.requester})` : '';
      showToast(`${prefix}: 「${payload.item.title}」${by}`);
    }
  } else if (payload.type === 'toggle-played' && payload.uid) {
    const idx = list.findIndex((x) => x.uid === payload.uid);
    if (idx === -1) return;
    list[idx] = { ...list[idx], played: Boolean(payload.played) };
    appState.setlist = list;
  } else if (payload.type === 'move' && payload.uid) {
    const idx = list.findIndex((x) => x.uid === payload.uid);
    const targetIdx = idx + (payload.delta || 0);
    if (idx === -1 || targetIdx < 0 || targetIdx >= list.length) return;
    [list[idx], list[targetIdx]] = [list[targetIdx], list[idx]];
    appState.setlist = list;
  } else if (payload.type === 'remove' && payload.uid) {
    appState.setlist = list.filter((x) => x.uid !== payload.uid);
  } else if (payload.type === 'clear') {
    appState.setlist = [];
    if (isRemote) {
      showToast('🗑️ メンバーがセットリストをクリアしました');
    }
  } else {
    return;
  }

  appState.updatedAt = Math.max(appState.updatedAt + 1, Date.now());
  renderSetlist();
  renderResult(false);
  updateMatchCounter();

  if (!isRemote && syncManager.isConnected) {
    syncManager.broadcastSetlist(payload);
  }
}

function requestAddSongFromRoulette(songId) {
  if (!syncManager.isConnected) return;
  const song = songById.get(songId);
  if (!song) return;

  if (isSongInSetlist(song.id, song.title)) {
    showToast(`「${song.title}」は既に追加されています`);
    return;
  }

  openConfirmModal(song);
}

function confirmAddSongToSetlist() {
  if (pendingAddSongId === null) return;
  const song = songById.get(pendingAddSongId);
  closeConfirmModal();
  if (!song) return;

  if (isSongInSetlist(song.id, song.title)) {
    showToast(`「${song.title}」は既に追加されています`);
    return;
  }

  const item = {
    uid: createUid(),
    songId: song.id,
    title: song.title,
    jpTitle: song.jpTitle || '',
    book: song.book || '',
    page: song.page || '',
    composer: song.composer || '',
    memo: '',
    requester: '',
    source: 'roulette',
    played: false,
    addedAt: new Date().toISOString(),
  };
  applySetlistAction({ type: 'add', item }, false);
  showToast(`🎼 「${song.title}」をセットリストに追加しました`);
}

function submitRequest(e) {
  e.preventDefault();
  const title = dom.reqTitle.value.trim();
  const memo = dom.reqMemo.value.trim();
  const requester = dom.reqUser.value.trim();
  if (!title) return;

  try {
    if (requester) localStorage.setItem('song_roulette_requester', requester);
  } catch {
    // Ignore storage errors
  }

  const lower = title.toLowerCase();
  const matchedSong = dataset
    ? dataset.songs.find((s) => s.title.toLowerCase() === lower)
    : null;

  const finalTitle = matchedSong ? matchedSong.title : title;
  const finalSongId = matchedSong ? matchedSong.id : null;

  if (isSongInSetlist(finalSongId, finalTitle)) {
    showToast(`「${finalTitle}」は既に追加されています`);
    return;
  }

  const item = {
    uid: createUid(),
    songId: finalSongId,
    title: finalTitle,
    jpTitle: matchedSong ? matchedSong.jpTitle || '' : '',
    book: matchedSong ? matchedSong.book || '' : '',
    page: matchedSong ? matchedSong.page || '' : '',
    composer: matchedSong ? matchedSong.composer || '' : '',
    memo,
    requester,
    source: 'request',
    played: false,
    addedAt: new Date().toISOString(),
  };

  applySetlistAction({ type: 'add', item }, false);
  dom.reqTitle.value = '';
  dom.reqMemo.value = '';
  showToast(`📩 「${item.title}」をリクエスト追加しました！`);
}

function buildSetlistText() {
  if (!appState.setlist || appState.setlist.length === 0) return '';
  const lines = ['🎼 セットリスト'];
  appState.setlist.forEach((item, idx) => {
    const check = item.played ? '✅' : '⬜';
    const parts = [
      `${idx + 1}. ${check} ${item.title}${item.jpTitle ? ` (${item.jpTitle})` : ''}`,
      item.book ? `[${item.book}${item.page ? ` p.${item.page}` : ''}]` : '',
      item.memo ? `(${item.memo})` : '',
      item.requester ? `req: ${item.requester}` : '',
    ].filter(Boolean);
    lines.push(parts.join(' '));
  });
  return lines.join('\n');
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

  if (current.some((c) => c.toLowerCase() === name.toLowerCase())) {
    showToast(`「${name}」はすでに Composer に設定されています`);
    return;
  }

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

  // Song title datalist (unique titles for request autocomplete)
  const titleSet = new Set();
  const titleFrag = document.createDocumentFragment();
  for (const s of dataset.songs) {
    if (!s.title || titleSet.has(s.title)) continue;
    titleSet.add(s.title);
    const opt = document.createElement('option');
    opt.value = s.title;
    titleFrag.appendChild(opt);
  }
  dom.songTitleDatalist.appendChild(titleFrag);

  try {
    const savedUser = localStorage.getItem('song_roulette_requester');
    if (savedUser) dom.reqUser.value = savedUser;
  } catch {
    // Ignore storage errors
  }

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
  // Composer inputs (progressive visibility)
  [
    [dom.composer1, dom.composer1Wiki],
    [dom.composer2, dom.composer2Wiki],
    [dom.composer3, dom.composer3Wiki],
  ].forEach(([input, link]) => {
    input.addEventListener('input', () => {
      updateWikiLink(link, input.value);
      updateComposerSlotsVisibility();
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

  dom.excludeSetlist.addEventListener('change', () => {
    readFiltersFromUI();
    updateMatchCounter();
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

  // Spin
  dom.spinBtn.addEventListener('click', spinRoulette);

  // Result list interactions
  dom.resultList.addEventListener('click', (e) => {
    const titleBtn = e.target.closest('.song-title-trigger.clickable');
    if (titleBtn) {
      const songId = Number(titleBtn.dataset.songId);
      if (!Number.isNaN(songId)) {
        hideSongPopover();
        requestAddSongFromRoulette(songId);
      }
      return;
    }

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

  // Hover popover on result items
  dom.resultList.addEventListener('mouseover', (e) => {
    const item = e.target.closest('.result-item');
    if (!item) return;
    // Do not show popover when hovering action icons/buttons on the right
    if (e.target.closest('.result-item-right')) {
      hideSongPopover();
      return;
    }
    const song = songById.get(Number(item.dataset.songId));
    if (song) {
      showSongPopover(song, e.clientX, e.clientY);
    }
  });

  dom.resultList.addEventListener('mousemove', (e) => {
    if (e.target.closest('.result-item-right')) {
      hideSongPopover();
      return;
    }
    const item = e.target.closest('.result-item');
    if (!item) {
      hideSongPopover();
      return;
    }
    if (dom.songPopover.classList.contains('hidden')) {
      const song = songById.get(Number(item.dataset.songId));
      if (song) showSongPopover(song, e.clientX, e.clientY);
    } else {
      positionSongPopover(e.clientX, e.clientY);
    }
  });

  dom.resultList.addEventListener('mouseleave', hideSongPopover);

  // Copy result URL & text
  dom.copyResultUrlBtn.addEventListener('click', () => {
    copyToClipboard(buildResultShareUrl(), '📋 結果URLをコピーしました！');
  });

  dom.copyTextBtn.addEventListener('click', () => {
    copyToClipboard(buildResultText(), '📝 抽選結果をテキストでコピーしました！');
  });

  // FAB & Drawer
  dom.setlistFab.addEventListener('click', openDrawer);
  dom.closeDrawerBtn.addEventListener('click', closeDrawer);
  dom.drawerBackdrop.addEventListener('click', closeDrawer);

  // Confirm modal
  dom.confirmCancelBtn.addEventListener('click', closeConfirmModal);
  dom.confirmAddBtn.addEventListener('click', confirmAddSongToSetlist);
  dom.confirmModalBackdrop.addEventListener('click', (e) => {
    if (e.target === dom.confirmModalBackdrop) closeConfirmModal();
  });

  // Escape key closes modal/drawer
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!dom.confirmModalBackdrop.classList.contains('hidden')) {
        closeConfirmModal();
      } else if (isDrawerOpen) {
        closeDrawer();
      }
    }
  });

  // Setlist & Request events
  dom.requestForm.addEventListener('submit', submitRequest);

  dom.setlistList.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    const uid = btn.dataset.uid;
    if (!uid) return;

    if (action === 'toggle-played') {
      const current = appState.setlist.find((x) => x.uid === uid);
      if (current) {
        applySetlistAction({ type: 'toggle-played', uid, played: !current.played }, false);
      }
    } else if (action === 'move-up') {
      applySetlistAction({ type: 'move', uid, delta: -1 }, false);
    } else if (action === 'move-down') {
      applySetlistAction({ type: 'move', uid, delta: 1 }, false);
    } else if (action === 'remove') {
      applySetlistAction({ type: 'remove', uid }, false);
    }
  });

  dom.copySetlistBtn.addEventListener('click', () => {
    copyToClipboard(buildSetlistText(), '📝 セットリストをテキストでコピーしました！');
  });

  dom.clearSetlistBtn.addEventListener('click', () => {
    if (appState.setlist.length === 0) return;
    if (window.confirm('セットリストをすべてクリアしますか？')) {
      applySetlistAction({ type: 'clear' }, false);
      showToast('🗑️ セットリストをクリアしました');
    }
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
    renderSetlist();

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

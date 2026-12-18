/* ============================================================
   CHESS ENGINE (core rules) + STOCKFISH + BACKEND HOOKS
   ============================================================ */

/* ---------- 1. Chess rules engine ---------- */
const pieceUnicode = {
  w: { k:'♔', q:'♕', r:'♖', b:'♗', n:'♘', p:'♙' },
  b: { k:'♚', q:'♛', r:'♜', b:'♝', n:'♞', p:'♟' }
};

function initBoard() {
  const b = Array.from({length:8}, () => Array(8).fill(null));
  const back = ['r','n','b','q','k','b','n','r'];
  for (let c=0;c<8;c++) {
    b[0][c] = {type:back[c], color:'b'};
    b[1][c] = {type:'p', color:'b'};
    b[6][c] = {type:'p', color:'w'};
    b[7][c] = {type:back[c], color:'w'};
  }
  return b;
}

function copyBoard(src) {
  return src.map(row => row.map(cell => cell ? {...cell} : null));
}

function isInside(r,c){ return r>=0 && r<8 && c>=0 && c<8; }

function getPseudoMoves(board, row, col) {
  const piece = board[row][col];
  if (!piece) return [];
  const moves = [];
  const color = piece.color, type = piece.type;
  const enemy = color === 'w' ? 'b' : 'w';

  const pushIfOk = (r,c) => {
    if (!isInside(r,c)) return false;
    const t = board[r][c];
    if (!t || t.color === enemy) { moves.push({row:r, col:c}); return true; }
    return false;
  };

  if (type === 'p') {
    const dir = color === 'w' ? -1 : 1;
    const startRow = color === 'w' ? 6 : 1;
    if (isInside(row+dir,col) && !board[row+dir][col]) {
      moves.push({row:row+dir, col});
      if (row === startRow && !board[row+2*dir][col]) moves.push({row:row+2*dir, col});
    }
    for (const dc of [-1,1]) {
      const nr = row+dir, nc = col+dc;
      if (isInside(nr,nc) && board[nr][nc] && board[nr][nc].color === enemy)
        moves.push({row:nr, col:nc});
    }
  }
  else if (type === 'n') {
    for (const [dr,dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]) {
      const nr=row+dr, nc=col+dc;
      if (isInside(nr,nc) && (!board[nr][nc] || board[nr][nc].color===enemy))
        moves.push({row:nr, col:nc});
    }
  }
  else if (type === 'b' || type === 'r' || type === 'q') {
    const dirs = [];
    if (type==='b' || type==='q') dirs.push([-1,-1],[-1,1],[1,-1],[1,1]);
    if (type==='r' || type==='q') dirs.push([-1,0],[1,0],[0,-1],[0,1]);
    for (const [dr,dc] of dirs) {
      let nr=row+dr, nc=col+dc;
      while (isInside(nr,nc)) {
        const t = board[nr][nc];
        if (!t) moves.push({row:nr, col:nc});
        else { if (t.color===enemy) moves.push({row:nr,col:nc}); break; }
        nr+=dr; nc+=dc;
      }
    }
  }
  else if (type === 'k') {
    for (const [dr,dc] of [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]]) {
      const nr=row+dr, nc=col+dc;
      if (isInside(nr,nc) && (!board[nr][nc] || board[nr][nc].color===enemy))
        moves.push({row:nr, col:nc});
    }
  }
  return moves;
}

function findKing(board, color) {
  for (let r=0;r<8;r++) for (let c=0;c<8;c++) {
    const p = board[r][c];
    if (p && p.type==='k' && p.color===color) return {row:r, col:c};
  }
  return null;
}

function isSquareAttacked(board, row, col, byColor) {
  for (let r=0;r<8;r++) for (let c=0;c<8;c++) {
    const p = board[r][c];
    if (!p || p.color !== byColor) continue;
    if (getPseudoMoves(board, r, c).some(m => m.row===row && m.col===col)) return true;
  }
  return false;
}

function isInCheck(board, color) {
  const k = findKing(board, color);
  if (!k) return false;
  return isSquareAttacked(board, k.row, k.col, color==='w' ? 'b' : 'w');
}

function getLegalMoves(board, row, col) {
  const piece = board[row][col];
  if (!piece) return [];
  const color = piece.color;
  return getPseudoMoves(board, row, col).filter(m => {
    const nb = copyBoard(board);
    nb[m.row][m.col] = {...nb[row][col]};
    nb[row][col] = null;
    // Promote pawn to queen for check test (so a pawn can't be pinned by its own promotion)
    if (nb[m.row][m.col].type === 'p' && (m.row===0 || m.row===7)) nb[m.row][m.col].type = 'q';
    return !isInCheck(nb, color);
  });
}

function hasAnyLegalMove(board, color) {
  for (let r=0;r<8;r++) for (let c=0;c<8;c++) {
    const p = board[r][c];
    if (p && p.color===color && getLegalMoves(board, r, c).length) return true;
  }
  return false;
}

/* ---------- 2. FEN conversion (for engine communication) ---------- */
function boardToFen(board, turn) {
  let fen = '';
  for (let r=0;r<8;r++) {
    let empty = 0;
    for (let c=0;c<8;c++) {
      const p = board[r][c];
      if (!p) { empty++; continue; }
      if (empty) { fen += empty; empty = 0; }
      const letter = p.type;
      fen += p.color === 'w' ? letter.toUpperCase() : letter;
    }
    if (empty) fen += empty;
    if (r < 7) fen += '/';
  }
  fen += ' ' + turn;
  // Castling rights & en-passant are simplified — we use '-' for both
  // (sufficient for Stockfish analysis of most positions, though castling
  // will not be offered by the engine in replies. See README note.)
  fen += ' - - 0 1';
  return fen;
}

/* ---------- 3. Stockfish WASM wrapper ---------- */
class StockfishEngine {
  constructor() {
    this.worker = null;
    this.ready = false;
    this.pendingResolvers = [];
  }

  async init() {
    if (this.worker) return;
    this.worker = new Worker('stockfish.js');
    this.worker.onmessage = (e) => {
      const line = typeof e.data === 'string' ? e.data : e.data.data || '';
      if (line === 'uciok') this.ready = true;
      for (const r of this.pendingResolvers) r(line);
    };
    this.worker.postMessage('uci');
    await this.waitFor(l => l === 'uciok', 5000);
    this.worker.postMessage('isready');
    await this.waitFor(l => l === 'readyok', 5000);
  }

  waitFor(predicate, timeoutMs=8000) {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pendingResolvers = this.pendingResolvers.filter(r => r !== handler);
        resolve(null);
      }, timeoutMs);
      const handler = (line) => {
        if (predicate(line)) {
          clearTimeout(timer);
          this.pendingResolvers = this.pendingResolvers.filter(r => r !== handler);
          resolve(line);
        }
      };
      this.pendingResolvers.push(handler);
    });
  }

  /**
   * Ask Stockfish for the best move.
   * @param {string} fen
   * @param {object} opts { depth, movetime, skill }
   */
  async bestMove(fen, opts = {}) {
    await this.init();
    const { depth = 12, movetime = 1500, skill = null } = opts;

    // Reset and configure
    this.worker.postMessage('stop');
    this.worker.postMessage('ucinewgame');
    if (skill !== null) this.worker.postMessage('setoption name Skill Level value ' + skill);
    this.worker.postMessage('position fen ' + fen);
    if (movetime) this.worker.postMessage('go movetime ' + movetime);
    else this.worker.postMessage('go depth ' + depth);

    const line = await this.waitFor(l => l.startsWith('bestmove'), (movetime || 60000) + 3000);
    if (!line) return null;
    const parts = line.split(' ');
    return { from: parts[1].slice(0,2), to: parts[1].slice(2,4), promotion: parts[1][4] || null, raw: line };
  }

  /**
   * Analyze a position, returning eval + best move + pv.
   */
  async analyze(fen, opts = {}) {
    await this.init();
    const { depth = 15, movetime = null } = opts;

    this.worker.postMessage('stop');
    this.worker.postMessage('ucinewgame');
    this.worker.postMessage('setoption name Skill Level value 20');
    this.worker.postMessage('position fen ' + fen);
    if (movetime) this.worker.postMessage('go movetime ' + movetime);
    else this.worker.postMessage('go depth ' + depth);

    let lastInfo = null;
    const handler = (line) => {
      if (line.startsWith('info') && line.includes('score')) lastInfo = line;
      if (line.startsWith('bestmove')) {
        const parts = line.split(' ');
        const best = parts[1];
        const result = {
          bestMove: best,
          bestFrom: best ? best.slice(0,2) : null,
          bestTo: best ? best.slice(2,4) : null,
          evaluation: parseEval(lastInfo),
          pv: parsePV(lastInfo),
          rawBest: line,
          rawInfo: lastInfo
        };
        this.pendingResolvers = this.pendingResolvers.filter(r => r !== handler);
        return result;
      }
    };

    return new Promise((resolve) => {
      const timeoutMs = (movetime || 30000) + 5000;
      const timer = setTimeout(() => {
        this.pendingResolvers = this.pendingResolvers.filter(r => r !== handler);
        resolve({ bestMove: null, evaluation: parseEval(lastInfo), pv: parsePV(lastInfo), timedOut: true });
      }, timeoutMs);

      const wrapped = (line) => {
        const res = handler(line);
        if (res) { clearTimeout(timer); resolve(res); }
      };
      this.pendingResolvers.push(wrapped);
    });
  }

  stop() { if (this.worker) this.worker.postMessage('stop'); }
  quit() { if (this.worker) { this.worker.terminate(); this.worker = null; this.ready = false; } }
}

function parseEval(infoLine) {
  if (!infoLine) return null;
  const mateMatch = infoLine.match(/score mate (-?\d+)/);
  if (mateMatch) return { type:'mate', value: parseInt(mateMatch[1],10) };
  const cpMatch = infoLine.match(/score cp (-?\d+)/);
  if (cpMatch) return { type:'cp', value: parseInt(cpMatch[1],10) };
  return null;
}

function parsePV(infoLine) {
  if (!infoLine) return [];
  const m = infoLine.match(/ pv (.+)$/);
  return m ? m[1].trim().split(/\s+/) : [];
}

/* ---------- 4. Backend (Maia / Lc0) ---------- */
const BACKEND_URL = 'http://localhost:5000';

async function backendAvailable() {
  try {
    const r = await fetch(BACKEND_URL + '/health', { method:'GET' });
    return r.ok;
  } catch { return false; }
}

async function backendAnalyze(engine, fen, depth) {
  const r = await fetch(BACKEND_URL + '/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ engine, fen, depth })
  });
  if (!r.ok) throw new Error('Backend error ' + r.status);
  return r.json();
}

/* ---------- 5. Game state ---------- */
let board, turn, selectedSquare, validMoves, gameOver;
let lastMove = null;
let moveCount = 0;
let playMode = false;       // whether we're in "vs computer" mode
let computerColor = null;   // 'w' or 'b'
let playEngineType = 'stockfish';
let playLevel = 1600;
let stockfish = new StockfishEngine();
let stockfishInitPromise = null;
let thinking = false;

const boardEl = document.getElementById('chessBoard');
const turnText = document.getElementById('turnText');
const messageEl = document.getElementById('message');
const moveCountEl = document.getElementById('moveCount');
const lastMoveEl = document.getElementById('lastMove');
const evalEl = document.getElementById('evalDisplay');
const backendStatusEl = document.getElementById('backendStatus');
const analysisOut = document.getElementById('analysisOutput');

/* ---------- 6. Rendering ---------- */
function render() {
  boardEl.innerHTML = '';
  for (let r=0;r<8;r++) for (let c=0;c<8;c++) {
    const sq = document.createElement('div');
    sq.className = 'square ' + ((r+c)%2===0 ? 'light' : 'dark');
    sq.dataset.row = r; sq.dataset.col = c;

    if (lastMove && ((lastMove.from.row===r && lastMove.from.col===c) ||
                     (lastMove.to.row===r   && lastMove.to.col===c))) {
      sq.classList.add('last-move');
    }
    if (selectedSquare && selectedSquare.row===r && selectedSquare.col===c)
      sq.classList.add('selected');
    if (validMoves.some(m => m.row===r && m.col===c))
      sq.classList.add('valid-move');

    const p = board[r][c];
    if (p) {
      const span = document.createElement('span');
      span.className = 'piece';
      span.textContent = pieceUnicode[p.color][p.type];
      sq.appendChild(span);
    }

    sq.addEventListener('click', () => onSquareClick(r, c));
    boardEl.appendChild(sq);
  }

  turnText.textContent = turn === 'w' ? 'White' : 'Black';
  moveCountEl.textContent = moveCount;
  lastMoveEl.textContent = lastMove
    ? `${String.fromCharCode(97+lastMove.from.col)}${8-lastMove.from.row} → ${String.fromCharCode(97+lastMove.to.col)}${8-lastMove.to.row}`
    : '—';
}

/* ---------- 7. Interaction ---------- */
function onSquareClick(row, col) {
  if (gameOver || thinking) return;

  // If playing vs computer, block clicks when it's the computer's turn
  if (playMode && computerColor === turn) return;

  const piece = board[row][col];

  if (!selectedSquare) {
    if (piece && piece.color === turn) {
      selectedSquare = {row, col};
      validMoves = getLegalMoves(board, row, col);
      render();
    }
    return;
  }

  const isMove = validMoves.some(m => m.row===row && m.col===col);
  if (isMove) {
    applyMove(selectedSquare, {row, col});
    selectedSquare = null; validMoves = [];
    render();
    afterMove();
  } else {
    if (piece && piece.color === turn) {
      selectedSquare = {row, col};
      validMoves = getLegalMoves(board, row, col);
    } else {
      selectedSquare = null; validMoves = [];
    }
    render();
  }
}

function applyMove(from, to, promotion = 'q') {
  const p = board[from.row][from.col];
  if (!p) return;

  board[to.row][to.col] = {...p};
  board[from.row][from.col] = null;

  // Pawn promotion (always to queen in this simplified UI)
  if (p.type === 'p' && (to.row === 0 || to.row === 7)) {
    board[to.row][to.col].type = promotion;
  }

  lastMove = { from, to };
  moveCount++;
  turn = turn === 'w' ? 'b' : 'w';
}

function afterMove() {
  const opponent = turn;
  const inCheck = isInCheck(board, opponent);
  const hasMove = hasAnyLegalMove(board, opponent);

  if (!hasMove) {
    gameOver = true;
    if (inCheck) {
      const winner = opponent === 'w' ? 'Black' : 'White';
      messageEl.textContent = `Checkmate! ${winner} wins. Use "Analyze Position" to review.`;
    } else {
      messageEl.textContent = 'Stalemate — draw.';
    }
    render();
    return;
  }
  if (inCheck) messageEl.textContent = `Check! ${opponent === 'w' ? 'White' : 'Black'} is in check.`;
  else messageEl.textContent = '';

  // Trigger computer move if needed
  if (playMode && !gameOver && turn === computerColor) {
    setTimeout(computerMove, 250);
  }
  render();
}

/* ---------- 8. Computer moves (Stockfish in-browser) ---------- */
const ratingToSkill = {
  800: 0,
  1200: 5,
  1600: 10,
  2000: 15,
  2400: 20
};
const ratingToTime = {
  800: 300,
  1200: 500,
  1600: 900,
  2000: 1400,
  2400: 2200
};

async function ensureStockfish() {
  if (!stockfishInitPromise) stockfishInitPromise = stockfish.init();
  await stockfishInitPromise;
}

async function computerMove() {
  if (thinking || gameOver) return;
  thinking = true;
  messageEl.textContent = 'Computer is thinking…';
  render();

  try {
    await ensureStockfish();
    const fen = boardToFen(board, turn);

    if (playEngineType === 'stockfish') {
      const skill = ratingToSkill[playLevel] ?? 10;
      const movetime = ratingToTime[playLevel] ?? 900;
      const res = await stockfish.bestMove(fen, { skill, movetime });
      if (res && res.from && res.to) {
        const from = { row: 8 - parseInt(res.from[1],10), col: res.from.charCodeAt(0)-97 };
        const to   = { row: 8 - parseInt(res.to[1],10),   col: res.to.charCodeAt(0)-97 };
        applyMove(from, to, res.promotion || 'q');
      } else {
        messageEl.textContent = 'Computer could not find a move.';
      }
    } else if (playEngineType === 'maia' || playEngineType === 'lc0') {
      // Uses backend
      const result = await backendAnalyze(playEngineType, fen, 12);
      if (result && result.bestmove) {
        const bm = result.bestmove; // e.g. "e2e4"
        const from = { row: 8 - parseInt(bm[1],10), col: bm.charCodeAt(0)-97 };
        const to   = { row: 8 - parseInt(bm[3],10), col: bm.charCodeAt(2)-97 };
        applyMove(from, to, bm[4] || 'q');
      } else {
        messageEl.textContent = 'Backend returned no move.';
      }
    }
  } catch (err) {
    console.error(err);
    messageEl.textContent = 'Engine error: ' + err.message;
  } finally {
    thinking = false;
    afterMove();
  }
}

/* ---------- 9. New game ---------- */
function newGame() {
  stockfish.stop();
  board = initBoard();
  turn = 'w';
  selectedSquare = null;
  validMoves = [];
  gameOver = false;
  lastMove = null;
  moveCount = 0;
  thinking = false;
  evalEl.textContent = '—';
  messageEl.textContent = '';
  analysisOut.innerHTML = '<em>No analysis yet.</em>';
  render();

  if (playMode && computerColor === 'w') {
    setTimeout(computerMove, 400);
  }
}

/* ---------- 10. Analysis (Stockfish / Maia / Lc0) ---------- */
async function analyzeCurrentPosition() {
  const engine = document.getElementById('analysisEngine').value;
  const depth = parseInt(document.getElementById('analysisDepth').value, 10);
  const fen = boardToFen(board, turn);

  analysisOut.innerHTML = `<em>Analyzing with ${engine} (depth ${depth})…</em>`;

  try {
    if (engine === 'stockfish') {
      await ensureStockfish();
      const res = await stockfish.analyze(fen, { depth });
      displayAnalysis(res, 'Stockfish');
    } else {
      // Maia / Lc0 via backend
      const ok = await backendAvailable();
      if (!ok) throw new Error(`Backend not running at ${BACKEND_URL}. Start backend/server.py to use ${engine}.`);
      const res = await backendAnalyze(engine, fen, depth);
      displayAnalysis(res, engine.toUpperCase());
    }
  } catch (err) {
    analysisOut.innerHTML = `<span style="color:#ff8a8a">⚠️ ${err.message}</span>`;
  }
}

function displayAnalysis(res, engineName) {
  let html = `<strong>${engineName}</strong> analysis\n`;
  if (res.bestMove || res.bestmove) {
    html += `Best move: <strong>${res.bestMove || res.bestmove}</strong>\n`;
  }
  if (res.evaluation) {
    const ev = res.evaluation;
    if (ev.type === 'mate') {
      html += `Evaluation: <strong>Mate in ${Math.abs(ev.value)}</strong> (${ev.value>0?'White':'Black'})\n`;
    } else {
      const pawns = (ev.value / 100).toFixed(2);
      html += `Evaluation: <strong>${pawns > 0 ? '+' : ''}${pawns}</strong> (${ev.value>0?'White':ev.value<0?'Black':'Equal'})\n`;
    }
  }
  if (res.pv && res.pv.length) {
    html += `PV: ${res.pv.slice(0,8).join(' ')}\n`;
  }
  if (res.info) {
    html += `\n${res.info}`;
  }
  analysisOut.innerHTML = html;
  if (res.evaluation) evalEl.textContent = formatEval(res.evaluation);
}

function formatEval(ev) {
  if (ev.type === 'mate') return `#${ev.value}`;
  const p = (ev.value / 100).toFixed(2);
  return (ev.value > 0 ? '+' : '') + p;
}

/* ---------- 11. UI wiring ---------- */
document.getElementById('newGameBtn').addEventListener('click', newGame);

document.getElementById('startPlayBtn').addEventListener('click', () => {
  playEngineType = document.getElementById('playEngine').value;
  playLevel = parseInt(document.getElementById('playLevel').value, 10);
  computerColor = document.getElementById('playAsBlack').checked ? 'w' : 'b';
  playMode = true;
  document.getElementById('stopPlayBtn').disabled = false;
  newGame();
});

document.getElementById('stopPlayBtn').addEventListener('click', () => {
  playMode = false;
  computerColor = null;
  thinking = false;
  stockfish.stop();
  document.getElementById('stopPlayBtn').disabled = true;
  messageEl.textContent = 'Computer stopped — manual play.';
});

document.getElementById('analyzeBtn').addEventListener('click', analyzeCurrentPosition);

/* ---------- 12. Startup ---------- */
async function boot() {
  board = initBoard();
  turn = 'w';
  selectedSquare = null;
  validMoves = [];
  gameOver = false;
  lastMove = null;
  moveCount = 0;
  render();

  backendStatusEl.textContent = 'checking…';
  const ok = await backendAvailable();
  backendStatusEl.textContent = ok ? '✅ connected' : '❌ offline (Maia/Lc0 unavailable)';

  // Enable backend-dependent engine options when backend is up
  if (ok) {
    document.querySelector('#playEngine option[value="maia"]').disabled = false;
    document.querySelector('#playEngine option[value="lc0"]').disabled = false;
  }
}

boot();

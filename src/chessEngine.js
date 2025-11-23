// ======== MODELO Y UTILIDADES ========

function createInitialBoard() {
  // 8x8, fila 0 = lado de negras, fila 7 = lado de blancas
  const emptyRow = () => Array(8).fill(null);

  const board = [];
  board[0] = ["br", "bn", "bb", "bq", "bk", "bb", "bn", "br"];
  board[1] = Array(8).fill("bp");
  board[2] = emptyRow();
  board[3] = emptyRow();
  board[4] = emptyRow();
  board[5] = emptyRow();
  board[6] = Array(8).fill("wp");
  board[7] = ["wr", "wn", "wb", "wq", "wk", "wb", "wn", "wr"];

  return board;
}

function createGame(gameId, totalSeconds) {
  return {
    id: gameId,
    players: { white: null, black: null },
    board: createInitialBoard(),
    turn: "white",
    clocks: { white: totalSeconds, black: totalSeconds },
    totalSeconds,
    status: "waiting",
    lastUpdate: null,
    winner: null,
    reason: null,
  };
}

function getOpponentColor(color) {
  return color === "white" ? "black" : "white";
}

function isInsideBoard(n) {
  return Number.isInteger(n) && n >= 0 && n < 8;
}

function cloneBoard(board) {
  return board.map((row) => row.slice());
}

function isPathClear(board, fr, fc, tr, tc) {
  const dRow = Math.sign(tr - fr);
  const dCol = Math.sign(tc - fc);
  let r = fr + dRow;
  let c = fc + dCol;

  while (r !== tr || c !== tc) {
    if (board[r][c]) return false;
    r += dRow;
    c += dCol;
  }
  return true;
}

// ======== MOVIMIENTOS POR PIEZA (PSEUDO-LEGALES) ========

function isPawnMoveLegal(board, fr, fc, tr, tc, color, target) {
  const dir = color === "white" ? -1 : 1; // blancas suben, negras bajan
  const startRow = color === "white" ? 6 : 1;
  const dr = tr - fr;
  const dc = tc - fc;

  // Movimiento normal hacia delante
  if (dc === 0) {
    // una casilla
    if (dr === dir && !target) return true;
    // dos casillas desde inicial
    if (
      fr === startRow &&
      dr === 2 * dir &&
      !target &&
      !board[fr + dir][fc]
    ) {
      return true;
    }
    return false;
  }

  // Captura diagonal
  if (Math.abs(dc) === 1 && dr === dir && target) {
    return true;
  }

  // Sin en passant en esta versión
  return false;
}

function isRookMoveLegal(board, fr, fc, tr, tc) {
  if (fr !== tr && fc !== tc) return false;
  return isPathClear(board, fr, fc, tr, tc);
}

function isBishopMoveLegal(board, fr, fc, tr, tc) {
  if (Math.abs(tr - fr) !== Math.abs(tc - fc)) return false;
  return isPathClear(board, fr, fc, tr, tc);
}

function isKnightMoveLegal(dr, dc) {
  return (
    (Math.abs(dr) === 2 && Math.abs(dc) === 1) ||
    (Math.abs(dr) === 1 && Math.abs(dc) === 2)
  );
}

function isKingMoveLegal(dr, dc) {
  // Sin enroque en esta versión (solo 1 casilla)
  return Math.max(Math.abs(dr), Math.abs(dc)) === 1;
}

// ======== JAQUE / MATE / AHOGADO ========

function findKing(board, color) {
  const prefix = color === "white" ? "w" : "b";
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = board[r][c];
      if (piece === `${prefix}k`) {
        return { row: r, col: c };
      }
    }
  }
  return null;
}

function isKingInCheck(board, color) {
  const kingPos = findKing(board, color);
  if (!kingPos) return false;

  const opp = getOpponentColor(color);
  const kr = kingPos.row;
  const kc = kingPos.col;
  const kingTarget = board[kr][kc];

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = board[r][c];
      if (!piece) continue;

      const pieceColor = piece[0] === "w" ? "white" : "black";
      if (pieceColor !== opp) continue;

      const type = piece[1];
      const dr = kr - r;
      const dc = kc - c;

      switch (type) {
        case "p":
          if (
            isPawnMoveLegal(board, r, c, kr, kc, pieceColor, kingTarget)
          ) {
            return true;
          }
          break;
        case "r":
          if (isRookMoveLegal(board, r, c, kr, kc)) return true;
          break;
        case "b":
          if (isBishopMoveLegal(board, r, c, kr, kc)) return true;
          break;
        case "q":
          if (
            isRookMoveLegal(board, r, c, kr, kc) ||
            isBishopMoveLegal(board, r, c, kr, kc)
          ) {
            return true;
          }
          break;
        case "n":
          if (isKnightMoveLegal(dr, dc)) return true;
          break;
        case "k":
          if (isKingMoveLegal(dr, dc)) return true;
          break;
      }
    }
  }

  return false;
}

function doesMoveLeaveKingInCheck(game, from, to, color) {
  const boardCopy = cloneBoard(game.board);
  const fr = from.row;
  const fc = from.col;
  const tr = to.row;
  const tc = to.col;

  const piece = boardCopy[fr][fc];
  if (!piece) return true;

  boardCopy[tr][tc] = piece;
  boardCopy[fr][fc] = null;

  // Promoción simple a dama
  const type = piece[1];
  const pieceColor = piece[0] === "w" ? "white" : "black";
  if (type === "p") {
    if (pieceColor === "white" && tr === 0) {
      boardCopy[tr][tc] = "wq";
    } else if (pieceColor === "black" && tr === 7) {
      boardCopy[tr][tc] = "bq";
    }
  }

  return isKingInCheck(boardCopy, color);
}

// ======== MOVIMIENTO TOTALMENTE LEGAL ========

function isMoveLegal(game, from, to, color) {
  const board = game.board;
  const fr = from.row;
  const fc = from.col;
  const tr = to.row;
  const tc = to.col;

  if (![fr, fc, tr, tc].every(isInsideBoard)) return false;
  if (fr === tr && fc === tc) return false;

  const piece = board[fr][fc];
  if (!piece) return false;

  const pieceColor = piece[0] === "w" ? "white" : "black";
  if (pieceColor !== color) return false;

  const target = board[tr][tc];
  if (target) {
    const targetColor = target[0] === "w" ? "white" : "black";
    if (targetColor === color) return false; // no te comes tus piezas
  }

  const type = piece[1];
  const dr = tr - fr;
  const dc = tc - fc;

  let patternOk = false;

  switch (type) {
    case "p":
      patternOk = isPawnMoveLegal(board, fr, fc, tr, tc, pieceColor, target);
      break;
    case "r":
      patternOk = isRookMoveLegal(board, fr, fc, tr, tc);
      break;
    case "b":
      patternOk = isBishopMoveLegal(board, fr, fc, tr, tc);
      break;
    case "q":
      patternOk =
        isRookMoveLegal(board, fr, fc, tr, tc) ||
        isBishopMoveLegal(board, fr, fc, tr, tc);
      break;
    case "n":
      patternOk = isKnightMoveLegal(dr, dc);
      break;
    case "k":
      patternOk = isKingMoveLegal(dr, dc);
      break;
    default:
      patternOk = false;
  }

  if (!patternOk) return false;

  // No puedes dejar a tu rey en jaque
  if (doesMoveLeaveKingInCheck(game, from, to, color)) return false;

  return true;
}

/**
 * ¿El color dado tiene algún movimiento legal?
 * Sirve para detectar jaque mate (jaque + sin movimientos)
 * o tablas por ahogado (sin jaque + sin movimientos).
 */
function hasAnyLegalMove(game, color) {
  const board = game.board;

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = board[r][c];
      if (!piece) continue;
      const pieceColor = piece[0] === "w" ? "white" : "black";
      if (pieceColor !== color) continue;

      for (let tr = 0; tr < 8; tr++) {
        for (let tc = 0; tc < 8; tc++) {
          if (isMoveLegal(game, { row: r, col: c }, { row: tr, col: tc }, color)) {
            return true;
          }
        }
      }
    }
  }

  return false;
}

// ======== EXPORTS ========

module.exports = {
  createInitialBoard,
  createGame,
  getOpponentColor,
  isInsideBoard,
  cloneBoard,
  isPathClear,
  isPawnMoveLegal,
  isRookMoveLegal,
  isBishopMoveLegal,
  isKnightMoveLegal,
  isKingMoveLegal,
  findKing,
  isKingInCheck,
  doesMoveLeaveKingInCheck,
  isMoveLegal,
  hasAnyLegalMove,
};

const express = require("express");
const http = require("http");
const path = require("path");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, "public")));

// ======== MODELO DE PARTIDA ========

/**
 * Estructura de game:
 * {
 *   id: string,
 *   players: { white: socketId | null, black: socketId | null },
 *   board: string[][],            // "wp", "bk", null...
 *   turn: "white" | "black",
 *   clocks: { white: number, black: number }, // en segundos
 *   totalSeconds: number,
 *   status: "waiting" | "active" | "ended",
 *   lastUpdate: number | null,    // timestamp ms para el reloj
 *   winner: "white" | "black" | null,
 *   reason: string | null
 * }
 *
 * NOTA: Para mantener el código manejable aquí:
 * - Implementamos movimientos correctos de todas las piezas.
 * - No permitimos dejar al rey en jaque.
 * - Detectamos jaque, jaque mate y tablas por ahogado.
 * - No implementamos enroque ni captura al paso (se pueden añadir luego).
 */
const games = {};

// ======== LÓGICA DE AJEDREZ ========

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

// --- Movimientos por tipo de pieza (pseudo-legales, sin considerar jaque) ---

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
  // En esta versión: solo movimiento de 1 casilla (sin enroque)
  return Math.max(Math.abs(dr), Math.abs(dc)) === 1;
}

// --- Utilidades de jaque / mate ---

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
  const kingTarget = board[kr][kc]; // siempre es el rey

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

/**
 * Movimiento completamente legal:
 * - Movimiento correcto de pieza.
 * - No captura tus piezas.
 * - No te dejas en jaque.
 * - No dependemos de game.turn aquí (eso se valida aparte).
 */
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
 * Usado para detectar mate (jaque + sin movimientos) o ahogado (sin jaque + sin movimientos).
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

// ======== SOCKET.IO ========

io.on("connection", (socket) => {
  console.log("Nuevo cliente:", socket.id);

  socket.on("joinGame", ({ gameId, minutes }) => {
    if (!gameId) {
      socket.emit("errorMessage", { message: "Falta el ID de partida." });
      return;
    }

    let game = games[gameId];
    if (!game) {
      const m = Number(minutes);
      const totalSeconds = Number.isFinite(m) && m > 0 ? Math.round(m * 60) : 300;
      game = createGame(gameId, totalSeconds);
      games[gameId] = game;
      console.log("Nueva partida creada:", gameId);
    }

    let color = "spectator";
    if (!game.players.white) {
      game.players.white = socket.id;
      color = "white";
    } else if (!game.players.black) {
      game.players.black = socket.id;
      color = "black";
    } else {
      color = "spectator";
    }

    socket.join(gameId);
    socket.data.gameId = gameId;
    socket.data.color = color;

    socket.emit("gameJoined", {
      gameId,
      color,
      board: game.board,
      clocks: game.clocks,
      turn: game.turn,
      status: game.status,
    });

    // Si ya hay dos jugadores, arrancamos el reloj
    if (
      game.players.white &&
      game.players.black &&
      game.status === "waiting"
    ) {
      game.status = "active";
      game.lastUpdate = Date.now();

      io.to(gameId).emit("gameStarted", {
        board: game.board,
        clocks: game.clocks,
        turn: game.turn,
        totalSeconds: game.totalSeconds,
      });
    }
  });

  socket.on("playerMove", ({ gameId, from, to }) => {
    const game = games[gameId];
    if (!game) {
      socket.emit("invalidMove", { reason: "Partida no encontrada." });
      return;
    }

    const color = socket.data.color;
    if (color !== "white" && color !== "black") {
      socket.emit("invalidMove", {
        reason: "Solo los jugadores pueden mover piezas.",
      });
      return;
    }

    if (game.status !== "active") {
      socket.emit("invalidMove", { reason: "La partida no está activa." });
      return;
    }

    if (game.turn !== color) {
      socket.emit("invalidMove", { reason: "No es tu turno." });
      return;
    }

    if (
      !from ||
      !to ||
      !Number.isInteger(from.row) ||
      !Number.isInteger(from.col) ||
      !Number.isInteger(to.row) ||
      !Number.isInteger(to.col)
    ) {
      socket.emit("invalidMove", { reason: "Coordenadas inválidas." });
      return;
    }

    if (!isMoveLegal(game, from, to, color)) {
      socket.emit("invalidMove", { reason: "Movimiento ilegal." });
      return;
    }

    // Aplicar movimiento sobre el tablero real
    const fr = from.row;
    const fc = from.col;
    const tr = to.row;
    const tc = to.col;

    const piece = game.board[fr][fc];
    if (!piece) {
      socket.emit("invalidMove", { reason: "No hay pieza en origen." });
      return;
    }

    game.board[tr][tc] = piece;
    game.board[fr][fc] = null;

    // Promoción simple a dama
    const type = piece[1];
    const pieceColor = piece[0] === "w" ? "white" : "black";
    if (type === "p") {
      if (pieceColor === "white" && tr === 0) {
        game.board[tr][tc] = "wq";
      } else if (pieceColor === "black" && tr === 7) {
        game.board[tr][tc] = "bq";
      }
    }

    const prevColor = color;
    game.turn = getOpponentColor(game.turn);
    game.lastUpdate = Date.now();

    // Evaluar estado tras el movimiento
    const nextColor = game.turn;
    const inCheckNext = isKingInCheck(game.board, nextColor);
    const hasMovesNext = hasAnyLegalMove(game, nextColor);

    // Enviar siempre el movimiento
    io.to(gameId).emit("move", {
      from,
      to,
      piece,
      board: game.board,
      clocks: game.clocks,
      turn: game.turn,
      check: inCheckNext ? nextColor : null,
    });

    if (!hasMovesNext) {
      // No hay movimientos: mate o ahogado
      game.status = "ended";

      if (inCheckNext) {
        game.winner = prevColor;
        game.reason = "checkmate";

        io.to(gameId).emit("gameOver", {
          reason: "checkmate",
          winner: prevColor,
          loser: nextColor,
          clocks: game.clocks,
        });
      } else {
        game.winner = null;
        game.reason = "stalemate";

        io.to(gameId).emit("gameOver", {
          reason: "stalemate",
          winner: null,
          clocks: game.clocks,
        });
      }
    }
  });

  socket.on("disconnect", () => {
    console.log("Cliente desconectado:", socket.id);
    // Se podría implementar abandono de partida aquí si quieres.
  });
});

// ======== RELOJ GLOBAL (actualiza tiempos y detecta timeout) ========

setInterval(() => {
  const now = Date.now();

  for (const gameId of Object.keys(games)) {
    const game = games[gameId];
    if (game.status !== "active" || !game.lastUpdate) continue;

    const elapsed = Math.floor((now - game.lastUpdate) / 1000);
    if (elapsed <= 0) continue;

    const color = game.turn;
    game.clocks[color] -= elapsed;
    game.lastUpdate = now;

    if (game.clocks[color] <= 0) {
      game.clocks[color] = 0;
      game.status = "ended";
      game.winner = getOpponentColor(color);
      game.reason = "timeout";

      io.to(gameId).emit("timeOut", {
        winner: game.winner,
        loser: color,
        clocks: game.clocks,
      });
    } else {
      io.to(gameId).emit("clockUpdate", {
        clocks: game.clocks,
        turn: game.turn,
      });
    }
  }
}, 1000);

// ======== ARRANQUE DEL SERVIDOR ========

server.listen(PORT, () => {
  console.log(`Servidor escuchando en http://localhost:${PORT}`);
});

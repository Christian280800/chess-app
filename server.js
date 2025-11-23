const express = require("express");
const http = require("http");
const path = require("path");
const { Server } = require("socket.io");

const {
  createGame,
  getOpponentColor,
  isMoveLegal,
  isKingInCheck,
  hasAnyLegalMove,
} = require("./src/chessEngine");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, "public")));

// ======== ALMACÉN DE PARTIDAS ========

/**
 * Estructura de game:
 * {
 *   id: string,
 *   players: { white: socketId | null, black: socketId | null },
 *   board: string[][],
 *   turn: "white" | "black",
 *   clocks: { white: number, black: number }, // segundos
 *   totalSeconds: number,
 *   status: "waiting" | "active" | "ended",
 *   lastUpdate: number | null,
 *   winner: "white" | "black" | null,
 *   reason: string | null
 * }
 */
const games = {};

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
    // Podrías implementar abandono de partida aquí si lo necesitas.
  });
});

// ======== RELOJ GLOBAL ========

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

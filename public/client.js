const socket = io();

// DOM elements
const boardEl = document.getElementById("board");
const statusEl = document.getElementById("status");
const messagesEl = document.getElementById("messages");
const whiteClockEl = document.getElementById("whiteClock");
const blackClockEl = document.getElementById("blackClock");
const turnIndicatorEl = document.getElementById("turnIndicator");

const joinBtn = document.getElementById("joinBtn");
const gameIdInput = document.getElementById("gameIdInput");
const timeSelect = document.getElementById("timeSelect");
const customMinutesInput = document.getElementById("customMinutesInput");

// Estado de la partida en el cliente
let gameId = null;
let myColor = null; // "white" | "black" | "spectator"
let boardState = []; // matriz 8x8 enviada por el servidor
let clocks = { white: 0, black: 0 }; // en segundos
let turn = "white"; // de quién es el turno
let gameStatus = "waiting"; // "waiting" | "active" | "ended"
let selectedSquare = null; // { row, col } o null

// --- Utilidades ---

function formatTime(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rest = s % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(rest).padStart(2, "0");
  return `${mm}:${ss}`;
}

function pieceToChar(code) {
  if (!code) return "";
  const isWhite = code[0] === "w";
  const type = code[1];

  const map = {
    k: isWhite ? "♔" : "♚",
    q: isWhite ? "♕" : "♛",
    r: isWhite ? "♖" : "♜",
    b: isWhite ? "♗" : "♝",
    n: isWhite ? "♘" : "♞",
    p: isWhite ? "♙" : "♟",
  };

  return map[type] || "";
}

function addMessage(text) {
  const div = document.createElement("div");
  div.textContent = text;
  messagesEl.appendChild(div);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function renderClocks() {
  whiteClockEl.textContent = formatTime(clocks.white);
  blackClockEl.textContent = formatTime(clocks.black);
}

function updateStatusText() {
  let base = "";

  if (myColor === "white") base += "Eres «blancas». ";
  else if (myColor === "black") base += "Eres «negras». ";
  else base += "Eres espectador. ";

  if (gameStatus === "waiting") {
    base += "Esperando a que ambos jugadores se conecten…";
  } else if (gameStatus === "active") {
    base += `Partida en juego. Turno de las ${
      turn === "white" ? "blancas" : "negras"
    }.`;
  } else {
    base += "La partida ha terminado.";
  }

  statusEl.textContent = base;
  turnIndicatorEl.textContent =
    "Turno actual: " + (turn === "white" ? "♟ Blancas" : "♚ Negras");
}

function renderBoard() {
  boardEl.innerHTML = "";

  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const square = document.createElement("div");
      square.classList.add("square");

      const isLight = (row + col) % 2 === 0;
      square.classList.add(isLight ? "light" : "dark");

      const pieceCode = boardState[row]?.[col] || null;

      if (pieceCode) {
        const char = pieceToChar(pieceCode);
        const span = document.createElement("span");
        span.textContent = char;
        span.classList.add(
          pieceCode[0] === "w" ? "piece-white" : "piece-black"
        );
        square.appendChild(span);
      }

      square.dataset.row = row;
      square.dataset.col = col;

      if (
        selectedSquare &&
        selectedSquare.row === row &&
        selectedSquare.col === col
      ) {
        square.classList.add("my-piece");
      }

      square.addEventListener("click", () => onSquareClick(row, col));
      boardEl.appendChild(square);
    }
  }
}

// --- Eventos de UI ---

timeSelect.addEventListener("change", () => {
  if (timeSelect.value === "custom") {
    customMinutesInput.classList.remove("hidden");
  } else {
    customMinutesInput.classList.add("hidden");
  }
});

joinBtn.addEventListener("click", () => {
  let id = gameIdInput.value.trim();
  if (!id) {
    id = "partida-" + Math.floor(Math.random() * 100000);
    gameIdInput.value = id;
  }

  let minutes;
  if (timeSelect.value === "custom") {
    minutes = parseFloat(customMinutesInput.value) || 5;
  } else {
    minutes = parseFloat(timeSelect.value);
  }

  gameId = id;
  addMessage(`Intentando unirse a la partida «${id}»…`);

  socket.emit("joinGame", { gameId: id, minutes });
});

// Manejo de clics en el tablero
function onSquareClick(row, col) {
  if (!gameId || gameStatus !== "active") return;
  if (myColor !== "white" && myColor !== "black") return;
  if (myColor !== turn) {
    addMessage("No es tu turno.");
    return;
  }

  const piece = boardState[row]?.[col] || null;

  // Primer clic: seleccionar pieza
  if (!selectedSquare) {
    if (!piece) return;

    const pieceColor = piece[0] === "w" ? "white" : "black";
    if (pieceColor !== myColor) {
      addMessage("Solo puedes mover tus propias piezas.");
      return;
    }

    selectedSquare = { row, col };
    renderBoard();
    return;
  }

  // Segundo clic: intentar mover
  const from = { ...selectedSquare };
  const to = { row, col };
  selectedSquare = null;
  renderBoard();

  socket.emit("playerMove", { gameId, from, to });
}

// --- Eventos Socket.io ---

socket.on("connect", () => {
  addMessage("Conectado al servidor.");
});

socket.on("gameJoined", (payload) => {
  gameId = payload.gameId;
  myColor = payload.color;
  boardState = payload.board;
  clocks = payload.clocks;
  turn = payload.turn;
  gameStatus = payload.status;

  renderBoard();
  renderClocks();
  updateStatusText();

  addMessage(
    `Te has unido a «${gameId}» como ${
      myColor === "white"
        ? "blancas"
        : myColor === "black"
        ? "negras"
        : "espectador"
    }.`
  );
});

socket.on("gameStarted", (payload) => {
  boardState = payload.board;
  clocks = payload.clocks;
  turn = payload.turn;
  gameStatus = "active";

  renderBoard();
  renderClocks();
  updateStatusText();

  addMessage("La partida ha comenzado.");
});

socket.on("move", (payload) => {
  boardState = payload.board;
  clocks = payload.clocks;
  turn = payload.turn;

  renderBoard();
  renderClocks();
  updateStatusText();

  const piece = pieceToChar(payload.piece);
  addMessage(
    `Movimiento: ${piece || "?"} de (${payload.from.row},${
      payload.from.col
    }) a (${payload.to.row},${payload.to.col}).`
  );

  if (payload.check) {
    const colorInCheck = payload.check === "white" ? "blancas" : "negras";
    addMessage(`⚠ Jaque a las ${colorInCheck}.`);
  }
});

socket.on("clockUpdate", (payload) => {
  clocks = payload.clocks;
  turn = payload.turn;
  renderClocks();
  updateStatusText();
});

socket.on("timeOut", (payload) => {
  clocks = payload.clocks;
  gameStatus = "ended";
  renderClocks();
  updateStatusText();

  const colorText = payload.winner === "white" ? "blancas" : "negras";
  addMessage(`⏱ Tiempo agotado. Ganan las ${colorText}.`);
});

socket.on("gameOver", (payload) => {
  if (payload.clocks) {
    clocks = payload.clocks;
    renderClocks();
  }
  gameStatus = "ended";
  updateStatusText();

  if (payload.reason === "checkmate") {
    const winnerText =
      payload.winner === "white" ? "blancas" : "negras";
    addMessage(`♛ Jaque mate. Ganan las ${winnerText}.`);
  } else if (payload.reason === "stalemate") {
    addMessage("½–½ Tablas por ahogado (no hay movimientos legales).");
  } else {
    addMessage("Partida finalizada: " + payload.reason);
  }
});

socket.on("invalidMove", (payload) => {
  addMessage("Movimiento ilegal: " + payload.reason);
});

socket.on("errorMessage", (payload) => {
  addMessage("Error: " + payload.message);
});

socket.on("disconnect", () => {
  addMessage("Desconectado del servidor.");
});

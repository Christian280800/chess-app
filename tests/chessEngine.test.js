const {
  createInitialBoard,
  createGame,
  isMoveLegal,
  isKingInCheck,
  hasAnyLegalMove,
} = require("../src/chessEngine");

describe("chessEngine - tablero inicial", () => {
  test("el tablero inicial tiene reyes y peones correctamente ubicados", () => {
    const board = createInitialBoard();

    // Reyes en e1 (wk) y e8 (bk)
    expect(board[7][4]).toBe("wk");
    expect(board[0][4]).toBe("bk");

    // Peones en filas 2 y 7 (índices 1 y 6)
    expect(board[1].every((p) => p === "bp")).toBe(true);
    expect(board[6].every((p) => p === "wp")).toBe(true);
  });
});

describe("chessEngine - movimientos de peón", () => {
  test("un peón blanco puede avanzar una o dos casillas desde la posición inicial", () => {
    const game = createGame("g1", 300);

    // Peón blanco en e2 (fila 6, columna 4)
    const from = { row: 6, col: 4 };

    // Una casilla hacia delante
    expect(
      isMoveLegal(game, from, { row: 5, col: 4 }, "white")
    ).toBe(true);

    // Dos casillas desde la posición inicial
    expect(
      isMoveLegal(game, from, { row: 4, col: 4 }, "white")
    ).toBe(true);
  });

  test("un peón blanco no puede moverse hacia atrás ni en horizontal", () => {
    const game = createGame("g2", 300);
    const from = { row: 6, col: 4 };

    // Hacia atrás
    expect(
      isMoveLegal(game, from, { row: 7, col: 4 }, "white")
    ).toBe(false);

    // En horizontal
    expect(
      isMoveLegal(game, from, { row: 6, col: 5 }, "white")
    ).toBe(false);
  });
});

describe("chessEngine - movimientos de torre", () => {
  test("la torre no puede saltar piezas", () => {
    const game = createGame("g3", 300);

    // Torre blanca en a1 (fila 7, col 0). Hay peones delante.
    const from = { row: 7, col: 0 };

    // Intentar mover a a4 (fila 4, col 0) debe ser ilegal por piezas en el camino
    expect(
      isMoveLegal(game, from, { row: 4, col: 0 }, "white")
    ).toBe(false);
  });

  test("la torre puede moverse si el camino está despejado", () => {
    const game = createGame("g4", 300);
    const board = game.board;

    // Liberar la columna a para la torre blanca en a1
    board[6][0] = null; // peón en a2
    board[5][0] = null; // casilla a3
    board[4][0] = null; // casilla a4

    const from = { row: 7, col: 0 };
    const to = { row: 4, col: 0 };

    expect(isMoveLegal(game, from, to, "white")).toBe(true);
  });
});

describe("chessEngine - jaque al rey", () => {
  test("detecta jaque simple de torre a rey", () => {
    const game = createGame("g5", 300);
    const board = game.board;

    // Limpiar tablero
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        board[r][c] = null;
      }
    }

    // Rey blanco en e1 (7,4), torre negra en e8 (0,4), sin piezas intermedias
    board[7][4] = "wk";
    board[0][4] = "br";

    expect(isKingInCheck(board, "white")).toBe(true);
    expect(isKingInCheck(board, "black")).toBe(false);
  });

  test("un movimiento que deja al rey en jaque es ilegal", () => {
    const game = createGame("g6", 300);
    const board = game.board;

    // Limpiar tablero
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        board[r][c] = null;
      }
    }

    // Rey blanco en e1 (7,4), torre blanca en e3 (5,4), torre negra en e8 (0,4)
    board[7][4] = "wk";
    board[5][4] = "wr";
    board[0][4] = "br";

    // Actualmente el rey NO está en jaque porque la torre blanca bloquea
    expect(isKingInCheck(board, "white")).toBe(false);

    // Si la torre blanca se mueve a otra columna, deja la columna libre ⇒ debería ser ilegal
    const from = { row: 5, col: 4 };
    const to = { row: 5, col: 5 };

    expect(isMoveLegal(game, from, to, "white")).toBe(false);
  });
});

describe("chessEngine - movimientos legales disponibles", () => {
  test("la posición inicial tiene al menos un movimiento legal para ambos colores", () => {
    const game = createGame("g7", 300);

    expect(hasAnyLegalMove(game, "white")).toBe(true);
    expect(hasAnyLegalMove(game, "black")).toBe(true);
  });

  test("una posición artificial sin movimientos legales devuelve false", () => {
    const game = createGame("g8", 300);
    const board = game.board;

    // Limpiar tablero
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        board[r][c] = null;
      }
    }

    // Rey blanco encerrado por sus propias piezas: no puede moverse a ninguna casilla
    board[0][0] = "wk";
    board[0][1] = "wp";
    board[1][0] = "wp";
    board[1][1] = "wp";

    // Sin piezas negras, por lo tanto no está en jaque, pero tampoco tiene movimientos legales
    expect(hasAnyLegalMove(game, "white")).toBe(false);
  });
});

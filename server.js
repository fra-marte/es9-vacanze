"use strict";

const fs = require("fs").promises;
const http = require("http");
const { Server } = require("socket.io");

require("./common.js")();

function randomBool() {
    return !!Math.floor(Math.random() * 2);
}

const hostname = "127.0.0.1";
const port = 8080;

const baseUrl = `http://${hostname}:${port}`;

function send_html(response, statusCode, html) {
    response.writeHead(statusCode, {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Length": Buffer.byteLength(html),
    });
    response.write(html, "utf8");
    response.end();
}

function send_404(response) {
    const body = "<!DOCTYPE html><html><body><h1>404 Questa pagina non esiste!</h1></body></html>";
    send_html(response, 404, body);
}

async function send_file(response, filepath) {
    const contentType = getContentType(filepath);

    await fs.readFile(filepath)
        .then((content) => {
            response.writeHead(200, {
                "Content-Type": contentType,
                "Content-Length": Buffer.byteLength(content),
            });
            response.write(content);
            response.end();
        })
        .catch((err) => {
            const msg = `[Errore Interno]: ${err.name}: ${err.message}`;
            response.writeHead(500, {
                "Content-Type": "text/plain; charset=utf-8",
                "Content-Length": Buffer.byteLength(msg),
            });
            response.write(msg, "utf8");
            response.end();
        });
}

function getContentType(path) {
    const extAssoc = {
        ".html": "text/html",
        ".css": "text/css",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".mp4": "video/mp4",
        ".js": "text/javascript",
    };

    for (const [extension, type] of Object.entries(extAssoc)) {
        if (path.endsWith(extension)) return type;
    }

    const fallbackMimeType = "application/octet-stream";

    console.error(`ERROR!!! content type di ${path} ci è sconosciuto, usiamo come fallback ${fallbackMimeType}`);
    return fallbackMimeType;
}

const GET_METHOD = "GET";
const POST_METHOD = "POST";

const supportedMethods = [ GET_METHOD ];

const server = http.createServer(async (request, response) => {
    const url = new URL(request.url, baseUrl);
    const params = url.searchParams;
    console.log(`[INFO] Method: ${request.method}, URL: ${url.pathname}, Params: ${params.size > 0 ? params : "<NONE>"}`);

    if (!supportedMethods.includes(request.method)) {
        console.error(`[ERRORE] Solo i metodi ${supportedMethods} sono supportati`);

        let msg = "<!DOCTYPE html><html><body><h1>";
        if (supportedMethods.length === 1) {
            msg += `Solo il metodo ${supportedMethods[0]} è supportato`;
        } else {
            msg += `Solo i metodi ${supportedMethods.join(", ")} sono supportati`;
        }
        msg += "</h1></body></html>";
        send_html(response, 405, msg);
        return;
    }

    switch (request.method) {
    case GET_METHOD:
        if (url.pathname === "/") {
            send_file(response, "index.html");
        } else {
            const path = url.pathname.substring(1);

            await fs.access(path)
                .then(() => {
                    send_file(response, path);
                })
                .catch(() => {
                    send_404(response);
                });
        }
        break;

    default:
        throw new Error("unreachable");
    }
});

const roomMaxSize = 2;
const roomUsers = [];
let gameIsOngoing = false;
let tictactoeCurrentPlayer = undefined;
let tictactoeOtherPlayer   = undefined;
let tictactoeSymbols       = {};
const boardWidth = 3;
const board = [
    SYMBOL_NONE, SYMBOL_NONE, SYMBOL_NONE,
    SYMBOL_NONE, SYMBOL_NONE, SYMBOL_NONE,
    SYMBOL_NONE, SYMBOL_NONE, SYMBOL_NONE,
];

const tictactoeCheckWin = () => {
    for (let y = 0; y < 3; y++) {
        const c0 = board[y * boardWidth + 0];
        const c1 = board[y * boardWidth + 1];
        const c2 = board[y * boardWidth + 2];
        if (c0 !== SYMBOL_NONE && c0 === c1 && c0 === c2) {
            return c0;
        }
    }

    for (let x = 0; x < 3; x++) {
        const c0 = board[0 * boardWidth + x];
        const c1 = board[1 * boardWidth + x];
        const c2 = board[2 * boardWidth + x];
        if (c0 !== SYMBOL_NONE && c0 === c1 && c0 === c2) {
            return c0;
        }
    }

    {
        const c0 = board[0 * boardWidth + 0];
        const c1 = board[1 * boardWidth + 1];
        const c2 = board[2 * boardWidth + 2];
        if (c0 !== SYMBOL_NONE && c0 === c1 && c0 === c2) {
            return c0;
        }
    }

    {
        const c0 = board[0 * boardWidth + 2];
        const c1 = board[1 * boardWidth + 1];
        const c2 = board[2 * boardWidth + 0];
        if (c0 !== SYMBOL_NONE && c0 === c1 && c0 === c2) {
            return c0;
        }
    }

    return SYMBOL_NONE;
};

const io = new Server();
io.attach(server);
io.on("connection", (socket) => {
    console.log(`[INFO] (socket.io) client connesso id=${socket.id}`);

    if (gameIsOngoing) {
        socket.emit("error-game-already-started");
        socket.disconnect(true);
        return;
    }

    if (roomUsers.length > roomMaxSize) throw new Error("unreachable");
    if (roomUsers.length === roomMaxSize) {
        socket.emit("error-room-full");
        socket.disconnect(true);
        return;
    }

    roomUsers.push({
        "name": socket.id,
        "ready": false,
    });
    io.emit("updated-room-users", roomUsers);

    socket.on("disconnect", () => {
        roomUsers.splice(roomUsers.indexOf(socket.id), 1);
        io.emit("updated-room-users", roomUsers);

        if (gameIsOngoing) {
            gameIsOngoing = false;
            io.emit("game-end-someone-disconnected");
            io.disconnectSockets(true);
        }
    });

    socket.on("change-ready", (readiness) => {
        if (gameIsOngoing) {
            socket.emit("error-game-already-started-cant-change-readiness");
            return;
        }

        const idx = roomUsers.findIndex((elem) => elem.name === socket.id);
        if (idx >= 0) {
            roomUsers[idx].ready = !!readiness;
            io.emit("updated-room-users", roomUsers);
        }

        // condizioni per iniziare a giocare
        if (roomUsers.length === roomMaxSize && roomUsers.every((user) => user.ready)) {
            gameIsOngoing = true;
            if (io.sockets.sockets.length > roomMaxSize) throw new Error("unreachable");

            const playersIds = Array.from(io.sockets.sockets.keys());
            const startingPlayerIdx = Math.floor(Math.random() * 2);

            tictactoeCurrentPlayer = playersIds[startingPlayerIdx];
            tictactoeOtherPlayer   = playersIds[1 - startingPlayerIdx];
            tictactoeSymbols = {};
            tictactoeSymbols[tictactoeCurrentPlayer] = SYMBOL_X;
            tictactoeSymbols[tictactoeOtherPlayer] = SYMBOL_O;

            const info = { "startingPlayerName": tictactoeCurrentPlayer };
            Object.assign(info, tictactoeSymbols);

            io.emit("game-start-tictactoe", info);

            for (let i = 0; i < boardWidth*boardWidth; i++) board[i] = SYMBOL_NONE;
        }
    });

    socket.on("tictactoe-put", (coordinates) => {
        if (!gameIsOngoing) {
            socket.emit("error-game-has-not-started-yet");
            socket.disconnect(true);
            return;
        }
        if (tictactoeCurrentPlayer !== socket.id) {
            socket.emit("error-tictactoe-not-your-turn");
            return;
        }

        const y = coordinates["y"];
        const x = coordinates["x"];
        if (!Number.isInteger(y) || !Number.isInteger(x) ||
            y < 0 || y > 2 ||
            x < 0 || x > 2) {
            socket.emit("error-tictactoe-invalid-data");
            return;
        }

        if (board[y * boardWidth + x] !== SYMBOL_NONE) {
            socket.emit("error-tictactoe-cell-occupied");
            return;
        }

        const symbol = tictactoeSymbols[tictactoeCurrentPlayer];

        board[y * boardWidth + x] = symbol;
        io.emit("updated-tictactoe-board", board);

        const winnerSymbol = tictactoeCheckWin();
        if (winnerSymbol !== SYMBOL_NONE) {
            gameIsOngoing = false;
            io.emit("game-end", symbol === winnerSymbol ? tictactoeCurrentPlayer : tictactoeOtherPlayer);
            io.disconnectSockets(true);
            return;
        } else if (board.every((cell) => cell !== SYMBOL_NONE)) {
            gameIsOngoing = false;
            io.emit("game-end", null);
            io.disconnectSockets(true);
            return;
        } else {
            [tictactoeCurrentPlayer, tictactoeOtherPlayer] = [tictactoeOtherPlayer, tictactoeCurrentPlayer];
        }

        console.log(`[INFO] (socket.io) ${socket.id} vuole piazzare il suo simbolo a (${y} ${x})`);
    });
});

console.log(`Listening to ${baseUrl}...`);
server.listen(port, hostname);

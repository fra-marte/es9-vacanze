"use strict";

const fs = require("fs").promises;
const http = require("http");
const { Server } = require("socket.io");

require("./common.js")();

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


const tictactoeBoardWidth = 3;

class Room {
    constructor(name) {
        this.name = name;
        this.users = [];
        this.maxSize = 2;
        this.gameIsOngoing = false;

        this.tictactoeCurrentPlayerId  = "";
        this.tictactoeOtherPlayerId    = "";
        this.tictactoePlayerToSymbol = {};
        this.tictactoeBoard = [
            SYMBOL_NONE, SYMBOL_NONE, SYMBOL_NONE,
            SYMBOL_NONE, SYMBOL_NONE, SYMBOL_NONE,
            SYMBOL_NONE, SYMBOL_NONE, SYMBOL_NONE,
        ];
    }

    tictactoeCheckWin() {
        const board = this.tictactoeBoard;
        const width = tictactoeBoardWidth;

        for (let y = 0; y < 3; y++) {
            const c0 = board[y * width + 0];
            const c1 = board[y * width + 1];
            const c2 = board[y * width + 2];
            if (c0 !== SYMBOL_NONE && c0 === c1 && c0 === c2) {
                return c0;
            }
        }

        for (let x = 0; x < 3; x++) {
            const c0 = board[0 * width + x];
            const c1 = board[1 * width + x];
            const c2 = board[2 * width + x];
            if (c0 !== SYMBOL_NONE && c0 === c1 && c0 === c2) {
                return c0;
            }
        }

        {
            const c0 = board[0 * width + 0];
            const c1 = board[1 * width + 1];
            const c2 = board[2 * width + 2];
            if (c0 !== SYMBOL_NONE && c0 === c1 && c0 === c2) {
                return c0;
            }
        }

        {
            const c0 = board[0 * width + 2];
            const c1 = board[1 * width + 1];
            const c2 = board[2 * width + 0];
            if (c0 !== SYMBOL_NONE && c0 === c1 && c0 === c2) {
                return c0;
            }
        }

        return SYMBOL_NONE;
    }

    newConnection(socket) {
        if (this.gameIsOngoing) {
            socket.emit("error-game-already-started");
            socket.disconnect(true);
            return;
        }

        if (this.users.length > this.maxSize) throw new Error("unreachable");
        if (this.users.length === this.maxSize) {
            socket.emit("error-room-full");
            socket.disconnect(true);
            return;
        }

        this.users.push({
            "socketId": socket.id,
            "name": socket.id,
            "ready": false,
        });
        socket.join(this.name);

        io.in(this.name).emit("updated-room-users", this.users);

        socket.on("disconnect", () => {
            const idx = this.users.findIndex((elem) => elem.socketId === socket.id);
            if (idx < 0) throw new Error("unreachable");
            this.users.splice(idx, 1);

            io.in(this.name).emit("updated-room-users", this.users);

            if (this.gameIsOngoing) {
                this.gameIsOngoing = false;
                io.in(this.name).emit("game-end-someone-disconnected");
                io.in(this.name).disconnectSockets(true);
            }
        });

        socket.on("change-ready", async (readiness) => {
            if (this.gameIsOngoing) {
                socket.emit("error-game-already-started-cant-change-readiness");
                return;
            }

            const idx = this.users.findIndex((elem) => elem.socketId === socket.id);
            if (idx >= 0) {
                this.users[idx].ready = !!readiness;
                io.in(this.name).emit("updated-room-users", this.users);
            }

            // condizioni per iniziare a giocare
            if (this.users.length === this.maxSize && this.users.every((user) => user.ready)) {
                this.gameIsOngoing = true;

                const sockets = new Map();
                for (const socket of await io.in(this.name).fetchSockets()) {
                    sockets.set(socket.id, socket);
                }
                if (sockets.length > this.maxSize) throw new Error("unreachable");

                const playersIds = Array.from(sockets.keys());
                const startingPlayerIdx = Math.floor(Math.random() * 2);

                this.tictactoeCurrentPlayerId = playersIds[startingPlayerIdx];
                this.tictactoeOtherPlayerId   = playersIds[1 - startingPlayerIdx];
                this.tictactoePlayerToSymbol = {};
                this.tictactoePlayerToSymbol[this.tictactoeCurrentPlayerId] = SYMBOL_X;
                this.tictactoePlayerToSymbol[this.tictactoeOtherPlayerId] = SYMBOL_O;

                const info = { "startingPlayerId": this.tictactoeCurrentPlayerId };
                Object.assign(info, this.tictactoePlayerToSymbol);

                io.in(this.name).emit("game-start-tictactoe", info);

                for (let i = 0; i < tictactoeBoardWidth*tictactoeBoardWidth; i++) this.tictactoeBoard[i] = SYMBOL_NONE;
            }
        });

        socket.on("change-name", (newName) => {
            this.users.find((elem) => elem.socketId === socket.id).name = newName;
            io.in(this.name).emit("updated-room-users", this.users);
        });

        socket.on("tictactoe-put", (coordinates) => {
            if (!this.gameIsOngoing) {
                socket.emit("error-game-has-not-started-yet");
                socket.disconnect(true);
                return;
            }
            if (this.tictactoeCurrentPlayerId !== socket.id) {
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

            if (this.tictactoeBoard[y * tictactoeBoardWidth + x] !== SYMBOL_NONE) {
                socket.emit("error-tictactoe-cell-occupied");
                return;
            }

            const symbol = this.tictactoePlayerToSymbol[this.tictactoeCurrentPlayerId];

            this.tictactoeBoard[y * tictactoeBoardWidth + x] = symbol;
            io.in(this.name).emit("updated-tictactoe-board", this.tictactoeBoard);

            const winnerSymbol = this.tictactoeCheckWin();
            if (winnerSymbol !== SYMBOL_NONE) {
                // qualcuno ha vinto

                this.gameIsOngoing = false;

                const winnerId = symbol === winnerSymbol ? this.tictactoeCurrentPlayerId : this.tictactoeOtherPlayerId;
                const winnerName = this.users.find((elem) => elem.socketId === winnerId).name;

                io.in(this.name).emit("game-end", winnerName);
                io.in(this.name).disconnectSockets(true);
                return;
            } else if (this.tictactoeBoard.every((cell) => cell !== SYMBOL_NONE)) {
                // pareggio

                this.gameIsOngoing = false;
                io.in(this.name).emit("game-end", null);
                io.in(this.name).disconnectSockets(true);
                return;
            } else {
                // si continua a giocare

                [this.tictactoeCurrentPlayerId, this.tictactoeOtherPlayerId] = [this.tictactoeOtherPlayerId, this.tictactoeCurrentPlayerId];
            }
        });
    }
}

const rooms = [
    new Room("room0"),
    new Room("room1"),
    new Room("room2"),
    new Room("room3"),
];

const io = new Server();
io.attach(server);
io.on("connection", (socket) => {
    console.log(`[INFO] (socket.io) client connesso id=${socket.id}`);

    const roomName = socket.handshake.query["room"];
    if (roomName === undefined) {
        socket.emit("error-room-name-not-provided");
        socket.disconnect(true);
        return;
    }

    const room = rooms.find((room) => room.name === roomName);
    if (room === undefined) {
        socket.emit("error-room-doesnt-exist");
        socket.disconnect(true);
        return;
    }

    room.newConnection(socket);
});

console.log(`Listening to ${baseUrl}...`);
server.listen(port, hostname);

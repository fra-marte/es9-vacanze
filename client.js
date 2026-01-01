"use strict";

function findElementByIdOrError(id) {
    const elem = document.getElementById(id);
    if (elem === null) throw new Error(`Elemento con id '${id}' non trovato`);
    return elem;
}

function symbolToString(sym) {
    switch (sym) {
    case SYMBOL_NONE: return "";
    case SYMBOL_X:    return "X";
    case SYMBOL_O:    return "O";
    }
    throw new Error("unreachable");
}

window.onload = () => {
    const usersList              = findElementByIdOrError("usersList");
    const readyCheckbox          = findElementByIdOrError("readyCheckbox");
    const changeNameField        = findElementByIdOrError("changeNameField");
    const changeNameButton       = findElementByIdOrError("changeNameButton");
    const roomFullDialog         = findElementByIdOrError("roomFullDialog");
    const retryConnectionButton  = findElementByIdOrError("retryConnectionButton");
    const goBackButton           = findElementByIdOrError("goBackButton");
    const connectionStatusViewer = findElementByIdOrError("connectionStatusViewer");
    const gameStatus             = findElementByIdOrError("gameStatus");
    const tictactoeBoard         = findElementByIdOrError("tictactoeBoard");
    const tictactoeInterface     = findElementByIdOrError("tictactoeInterface");

    let roomUsers = undefined;
    let ready = false;
    let gameStarted = false;

    let itsMyTurn = undefined;
    let currentPlayerId = undefined;
    let currentSymbol = SYMBOL_NONE;
    const boardWidth = 3;
    let board = [
        SYMBOL_NONE, SYMBOL_NONE, SYMBOL_NONE,
        SYMBOL_NONE, SYMBOL_NONE, SYMBOL_NONE,
        SYMBOL_NONE, SYMBOL_NONE, SYMBOL_NONE,
    ];

    const CONNECTION_TRYING_TO_CONNECT     = 0;
    const CONNECTION_OK                    = 1;
    const CONNECTION_SERVER_NOT_REACHABLE  = 2;
    const CONNECTION_INTERRUPTED_BY_SERVER = 3;

    let connectionStatus = undefined;
    const updateConnectionStatus = (newStatus) => {
        switch (newStatus) {
        case CONNECTION_TRYING_TO_CONNECT:
            connectionStatusViewer.textContent = "Tentando di connettersi al server...";
            connectionStatusViewer.style.backgroundColor = "cornflowerblue";
            connectionStatusViewer.style.color = "black";
            break;

        case CONNECTION_OK:
            connectionStatusViewer.textContent = "OK!";
            connectionStatusViewer.style.backgroundColor = "lightgreen";
            connectionStatusViewer.style.color = "black";
            break;

        case CONNECTION_SERVER_NOT_REACHABLE:
            connectionStatusViewer.textContent = "Impossibile raggiungere il server";
            connectionStatusViewer.style.backgroundColor = "red";
            connectionStatusViewer.style.color = "white";
            break;

        case CONNECTION_INTERRUPTED_BY_SERVER:
            connectionStatusViewer.textContent = "Il server ha interrotto la connessione";
            connectionStatusViewer.style.backgroundColor = "lightgray";
            connectionStatusViewer.style.color = "black";
            break;

        default: throw new Error("unreachable");
        }

        connectionStatus = newStatus;
    };

    const updateUsersList = () => {
        usersList.textContent = "";
        for (const { socketId, name, ready } of roomUsers) {
            const item = document.createElement("li");
            item.textContent = name;
            if (socketId === socket.id) {
                item.textContent += " (sei tu!)";
                item.style.textDecoration = "underline gray";

                changeNameField.placeholder = name;
            }

            if (!gameStarted) {
                if (ready) item.textContent += " (Pronto)";
                else       item.textContent += " (In attesa)";
            }

            usersList.append(item);
        }

    }

    const updateTictactoeBoard = () => {
        let y = 0;
        for (const row of tictactoeBoard.children) {
            let x = 0;
            for (const cell of row.children) {
                cell.textContent = symbolToString(board[y * boardWidth + x]);

                x += 1;
            }

            y += 1;
        }
    };

    const updateTictactoeInterface = () => {
        tictactoeInterface.textContent = "È il turno di: ";
        tictactoeInterface.textContent += roomUsers.find((elem) => elem.socketId === currentPlayerId).name; 
        if (itsMyTurn) {
            tictactoeInterface.textContent += " (sei tu!)";
            tictactoeInterface.style.textDecoration = "underline gray";

            tictactoeBoard.style.cursor = "pointer";
        } else {
            tictactoeInterface.style.textDecoration = "";

            tictactoeBoard.style.cursor =  "not-allowed";
        }
        tictactoeInterface.textContent += ` (simbolo: ${symbolToString(currentSymbol)})`;
    };

    updateConnectionStatus(CONNECTION_TRYING_TO_CONNECT);
    const socket = io(window.location.host + window.location.search);

    socket.on("connect", () => {
        updateConnectionStatus(CONNECTION_OK);
        console.log("Connesso tramite WebSocket");

        readyCheckbox.checked = false;
        if (readyCheckbox.disabled) {
            readyCheckbox.disabled = false;
            readyCheckbox.onchange = () => {
                ready = readyCheckbox.checked;
                socket.emit("change-ready", ready);
            };
        }

        changeNameField.disabled = false;
        changeNameField.placeholder = socket.id;

        changeNameField.onkeydown = (e) => {
            if (e.code === "Enter") changeNameButton.click();
        };

        changeNameButton.disabled = false;
        changeNameButton.onclick = () => {
            const newName = changeNameField.value.trim();
            if (newName.length > 0) {
                socket.emit("change-name", newName);
                changeNameField.value = "";
            }
        };
    });

    socket.on("error-room-name-not-provided", () => {
        console.error("TODO: error-room-name-not-provided");
    });
    socket.on("error-room-doesnt-exist", () => {
        console.error("TODO: error-room-doesnt-exist");
    });

    roomFullDialog.onclose = () => {
        switch (roomFullDialog.returnValue) {
        case "retry":
            window.location.reload();
            break;
        case "go-back":
            window.location.assign(window.location.origin);
            break;
        default: throw new Error("unreachable");
        }
    };
    retryConnectionButton.onclick = goBackButton.onclick = (e) => {
        roomFullDialog.close(e.target.value);
    };

    socket.on("disconnect", () => {
        if (connectionStatus === CONNECTION_INTERRUPTED_BY_SERVER) return;
        updateConnectionStatus(CONNECTION_SERVER_NOT_REACHABLE);
        readyCheckbox.disabled    = true;
        changeNameField.disabled  = true;
        changeNameButton.disabled = true;
    });

    socket.on("error-game-already-started", () => {
        updateConnectionStatus(CONNECTION_INTERRUPTED_BY_SERVER);
        roomFullDialog.showModal();
    });

    socket.on("error-room-full", () => {
        updateConnectionStatus(CONNECTION_INTERRUPTED_BY_SERVER);
        roomFullDialog.showModal();
    });

    socket.on("error-game-already-started-cant-change-readiness", () => {
        readyCheckbox.checked = true;
        ready = true;
        console.error("TODO: error-game-already-started-cant-change-readiness");
    });

    socket.on("updated-room-users", (newRoomUsers) => {
        if (gameStarted) return;

        roomUsers = newRoomUsers;

        updateUsersList();

        if (roomUsers.length === 2) {
            gameStatus.textContent = "In attesa che tutti i giocatori siano pronti...";
        } else {
            gameStatus.textContent = "In attesa che entrino abbastanza giocatori...";
        }
    });

    socket.on("game-start-tictactoe", (info) => {
        gameStarted = true;

        readyCheckbox.disabled    = true;
        changeNameField.disabled  = true;
        changeNameButton.disabled = true;
        gameStatus.textContent = "Gioco in corso!";
        updateUsersList();

        currentPlayerId = info["startingPlayerId"];
        currentSymbol = info[currentPlayerId];
        itsMyTurn = currentPlayerId === socket.id;

        tictactoeBoard.hidden = undefined;
        updateTictactoeInterface();
    });


    let y = 0;
    for (const row of tictactoeBoard.children) {
        let x = 0;
        for (const cell of row.children) {
            cell.y = y;
            cell.x = x;

            cell.onclick = () => {
                socket.emit("tictactoe-put", {
                    y: cell.y,
                    x: cell.x
                });
            }
            x += 1;
        }

        y += 1;
    }

    socket.on("updated-tictactoe-board", (newBoard) => {
        board = newBoard;
        updateTictactoeBoard();

        currentPlayerId = roomUsers.find((user) => user.socketId !== currentPlayerId).socketId;
        currentSymbol = currentSymbol === SYMBOL_X ? SYMBOL_O : SYMBOL_X;
        itsMyTurn = !itsMyTurn;

        updateTictactoeInterface();
    });

    socket.on("error-game-has-not-started-yet", () => { console.error("TODO: error-game-has-not-started-yet"); });
    socket.on("error-tictactoe-not-your-turn" , () => { console.error("TODO: error-tictactoe-not-your-turn" ); });
    socket.on("error-tictactoe-invalid-data"  , () => { console.error("TODO: error-tictactoe-invalid-data"  ); });
    socket.on("error-tictactoe-cell-occupied" , () => { console.error("TODO: error-tictactoe-cell-occupied" ); });

    socket.on("game-end-someone-disconnected", () => {
        gameStatus.textContent = "Qualcuno si è disconnesso, gioco interrotto!";
        updateConnectionStatus(CONNECTION_INTERRUPTED_BY_SERVER);
    });
    socket.on("game-end", (winnerName) => {
        gameStatus.textContent = "Gioco finito, andate in pace!";
        if (typeof winnerName !== "string") {
            tictactoeInterface.textContent = "Pareggio!";
        } else {
            tictactoeInterface.textContent = `Ha vinto ${winnerName}!`;
        }
        updateConnectionStatus(CONNECTION_INTERRUPTED_BY_SERVER);
    });
};

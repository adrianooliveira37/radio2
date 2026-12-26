const express = require('express');
const http = require('http');
const path = require('path');
const cors = require('cors');
const { ExpressPeerServer } = require('peer');
const socketIO = require('socket.io');
const swaggerUi = require('swagger-ui-express');
const swaggerJsdoc = require('swagger-jsdoc');

const app = express();
const server = http.createServer(app);

// Habilita CORS para todas as requisições HTTP (Express)
app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

// Configuração do CORS para Socket.io
const io = socketIO(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

// Configuração do servidor PeerJS integrado montado estritamente no caminho /peerjs
const peerServer = ExpressPeerServer(server, {
  debug: true,
  path: '/'
});

app.use('/peerjs', peerServer);

// Configura o Express para entregar arquivos estáticos da pasta raiz
app.use(express.static(path.join(__dirname)));

// Configuração do Swagger UI
const swaggerOptions = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'Fenix PTT Pro API',
      version: '1.0.0',
      description: 'Documentação da API REST e WebSockets do servidor Fenix PTT',
    },
    servers: [
      {
        url: 'https://radio2-yocz.onrender.com',
        description: 'Servidor de Produção (Render)'
      },
      {
        url: 'http://localhost:3000',
        description: 'Servidor Local'
      }
    ],
  },
  apis: ['./server.js'],
};

const swaggerDocs = swaggerJsdoc(swaggerOptions);
app.use('/docs', swaggerUi.serve, swaggerUi.setup(swaggerDocs));

/**
 * @swagger
 * /api/status:
 *   get:
 *     summary: Retorna o status atual do servidor e contagem de usuários
 *     responses:
 *       200:
 *         description: Status do servidor retornado com sucesso
 */
app.get('/api/status', (req, res) => {
  res.json({
    status: 'online',
    uptime: process.uptime(),
    activeUsersCount: Object.keys(users).length,
    timestamp: new Date().toISOString()
  });
});

/**
 * @swagger
 * /api/users:
 *   get:
 *     summary: Retorna a lista de usuários conectados na escuta
 *     responses:
 *       200:
 *         description: Lista de usuários online
 */
app.get('/api/users', (req, res) => {
  const userList = Object.values(users);
  res.json({
    count: userList.length,
    users: userList
  });
});

// Rota principal: Entrega o index.html
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// Rota para o grupo.html
app.get('/grupo.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'grupo.html'));
});

// Objeto para guardar o estado dos usuários conectados
let users = {};

io.on('connection', (socket) => {
  console.log('🟢 Novo cliente Socket.io:', socket.id);

  // Registro inicial instantâneo no momento da conexão
  users[socket.id] = {
    peerId: socket.id,
    name: 'Usuário Conectando...',
    isTalking: false
  };
  broadcastPresence();

  // 1. Registro do usuário com nome e peerId definitivos
  socket.on('register', (data) => {
    users[socket.id] = {
      peerId: data.peerId || socket.id,
      name: data.name || 'Usuário',
      isTalking: false
    };
    console.log(`👤 Usuário registrado: ${users[socket.id].name} (${users[socket.id].peerId})`);
    broadcastPresence();
  });

  // 2. Escuta o estado de fala e avisa o grupo
  socket.on('talking_state', (data) => {
    if (users[socket.id]) {
      users[socket.id].isTalking = data.isTalking;
      console.log(`🎤 ${users[socket.id].name} está falando: ${data.isTalking}`);

      // Avisa todos os outros quem está transmitindo
      socket.broadcast.emit('user_talking', {
        peerId: users[socket.id].peerId,
        name: users[socket.id].name,
        isTalking: data.isTalking
      });

      broadcastPresence();
    }
  });

  // Relay de áudio PCM via Socket.io
  socket.on('audio_chunk', (data) => {
    socket.broadcast.emit('audio_chunk', data);
  });

  // 3. Desconexão
  socket.on('disconnect', () => {
    if (users[socket.id]) {
      console.log(`🔴 Usuário saiu: ${users[socket.id].name}`);
      
      if (users[socket.id].isTalking) {
        socket.broadcast.emit('user_talking', {
          peerId: users[socket.id].peerId,
          name: users[socket.id].name,
          isTalking: false
        });
      }
      
      delete users[socket.id];
      broadcastPresence();
    }
  });

  function broadcastPresence() {
    const userList = Object.values(users);
    io.emit('presence', userList);
  }
});

const PORT = process.env.PORT || 3000;
const HOST = '0.0.0.0';

server.listen(PORT, HOST, () => {
  console.log(`🚀 Servidor da Rádio rodando na porta ${PORT} no IP ${HOST}`);
});

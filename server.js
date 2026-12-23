const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');
const multer = require('multer');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] }
});

const uploadsDir = path.join(__dirname, 'public/uploads');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_, __, cb) => cb(null, uploadsDir),
  filename: (_, file, cb) => cb(null, Date.now() + path.extname(file.originalname))
});
const upload = multer({ storage });

app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(uploadsDir));

const MESSAGES_FILE = path.join(__dirname, 'messages.json');
const STORIES_FILE = path.join(__dirname, 'stories.json');
const PRIVATE_MESSAGES_FILE = path.join(__dirname, 'private_messages.json');

function loadJsonArray(filePath) {
  if (!fs.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    return [];
  }
}

function saveJsonArray(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function loadJsonObject(filePath) {
  if (!fs.existsSync(filePath)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (err) {
    return {};
  }
}

function saveJsonObject(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function normalizePhone(phone) {
  return String(phone || '').replace(/\s+/g, '').trim();
}

function getPrivateRoomId(phoneA, phoneB) {
  return 'dm_' + [normalizePhone(phoneA), normalizePhone(phoneB)].sort().join('_');
}

function getOnlineUsersList() {
  const map = new Map();
  Object.values(users).forEach((u) => {
    const key = normalizePhone(u.phone);
    if (key) map.set(key, { name: u.name, phone: u.phone });
  });
  return Array.from(map.values());
}

const users = {};
let messages = loadJsonArray(MESSAGES_FILE);
let stories = loadJsonArray(STORIES_FILE);
let privateChats = loadJsonObject(PRIVATE_MESSAGES_FILE);

io.on('connection', (socket) => {
  socket.emit('chat history', messages);
  socket.emit('stories_history', stories);

  socket.on('request_group_history', () => {
    socket.emit('chat history', messages);
  });

  socket.on('register', (userData) => {
    const name = (userData?.name || '').trim();
    const phone = (userData?.phone || '').trim();
    if (!name || !phone) return;

    users[socket.id] = { name, phone };
    socket.data.name = name;
    socket.data.phone = phone;

    // غرفة شخصية بالرقم عشان لو الطرف التاني مش جوه الروم وقت الإرسال يقدر يوصله إشعار/تحديث
    socket.join('user_' + normalizePhone(phone));

    io.emit('online users', getOnlineUsersList());
  });

  // الدخول في شات خاص بين طرفين وجلب تاريخه فقط
  socket.on('join_private', ({ myPhone, targetPhone }) => {
    const sender = normalizePhone(myPhone || socket.data.phone);
    const target = normalizePhone(targetPhone);
    if (!sender || !target) return;

    const roomId = getPrivateRoomId(sender, target);
    socket.join(roomId);

    socket.emit('private_history', {
      targetPhone: target,
      messages: privateChats[roomId] || []
    });
  });

  // إرسال رسالة خاصة (نص / صورة / ريكورد) للطرفين فقط
  socket.on('private_message', (data) => {
    const senderPhone = normalizePhone(data?.senderPhone || socket.data.phone);
    const targetPhone = normalizePhone(data?.targetPhone);
    const author = (data?.author || socket.data.name || '').trim();
    const text = (data?.text || '').trim();
    const fileUrl = (data?.fileUrl || '').trim();

    if (!senderPhone || !targetPhone || (!text && !fileUrl)) return;

    const roomId = getPrivateRoomId(senderPhone, targetPhone);
    const msg = {
      id: Date.now() + '-' + Math.random().toString(36).slice(2, 7),
      author,
      senderPhone,
      targetPhone,
      text,
      fileUrl,
      time: data?.time || ''
    };

    if (!privateChats[roomId]) privateChats[roomId] = [];
    privateChats[roomId].push(msg);
    if (privateChats[roomId].length > 300) privateChats[roomId].shift();
    saveJsonObject(PRIVATE_MESSAGES_FILE, privateChats);

    io.to(roomId).emit('private_message', msg);
    io.to('user_' + targetPhone).emit('private_notification', msg);
  });

  // استقبال رسالة جماعية وحفظها وبعتها للكل
  socket.on('chat message', (data) => {
    if (!data || (!data.text && !data.fileUrl)) return;
    messages.push(data);
    if (messages.length > 200) messages.shift();
    saveJsonArray(MESSAGES_FILE, messages);
    io.emit('chat message', data);
  });

  // استقبال ستوري جديدة وحفظها وبعتها للكل
  socket.on('new_story', (story) => {
    if (!story || !story.text) return;
    stories.unshift(story);
    if (stories.length > 50) stories.pop();
    saveJsonArray(STORIES_FILE, stories);
    io.emit('story_received', story);
  });

  socket.on('disconnect', () => {
    delete users[socket.id];
    io.emit('online users', getOnlineUsersList());
  });
});

app.post('/upload', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).send('لم يتم رفع ملف.');
  res.json({ fileUrl: `/uploads/${req.file.filename}` });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on http://0.0.0.0:${PORT}`);
});
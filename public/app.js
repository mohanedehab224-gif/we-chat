const socket = io();

const loginOverlay = document.getElementById('login-overlay');
const loginForm = document.getElementById('login-form');
const loginSubtitle = document.getElementById('login-subtitle');
const stepPhone = document.getElementById('step-phone');
const stepOtp = document.getElementById('step-otp');
const loginNameInput = document.getElementById('login-name');
const loginPhoneInput = document.getElementById('login-phone');
const otpStatus = document.getElementById('otp-status');
const otpInput = document.getElementById('otp-input');
const verifyOtpBtn = document.getElementById('verify-otp-btn');
const resendOtpBtn = document.getElementById('resend-otp-btn');

const chatArea = document.getElementById('chat-area');
const chatForm = document.getElementById('chat-form');
const messageInput = document.getElementById('message-input');
const fileInput = document.getElementById('file-input');
const recordBtn = document.getElementById('record-btn');
const onlineCount = document.getElementById('online-count');
const onlineModal = document.getElementById('online-modal');
const onlineUsersList = document.getElementById('online-users-list');
const closeOnlineBtn = document.getElementById('close-online-btn');
const storiesBar = document.getElementById('stories-bar');
const addStoryBtn = document.getElementById('add-story-btn');
const headerInfo = document.querySelector('.header-info');

let currentUser = '';
let currentPhone = '';
let generatedOtp = '';
let pendingUser = '';
let pendingPhone = '';
let stories = [];
let onlineUsersCache = [];

// null = دردشة جماعية، أو رقم الهاتف = شات خاص مع الشخص ده
let activeChatPhone = null;
let activeChatName = '';

let mediaRecorder = null;
let audioChunks = [];
let isRecording = false;

function normalizePhone(phone) {
  return String(phone || '').replace(/\s+/g, '').trim();
}

function updateChatHeaderBadge() {
  if (!headerInfo) return;
  let badge = document.getElementById('active-chat-badge');
  if (!badge) {
    badge = document.createElement('button');
    badge.type = 'button';
    badge.id = 'active-chat-badge';
    badge.style.cssText =
      'margin-right:8px;padding:4px 10px;border-radius:999px;border:none;cursor:pointer;font-size:0.8rem;';
    badge.addEventListener('click', () => {
      activeChatPhone = null;
      activeChatName = '';
      updateChatHeaderBadge();
      socket.emit('request_group_history');
    });
    headerInfo.appendChild(badge);
  }

  if (activeChatPhone) {
    badge.textContent = `خاص: ${activeChatName || activeChatPhone} (رجوع للعام)`;
    badge.style.display = 'inline-block';
  } else {
    badge.style.display = 'none';
  }
}

function hideLogin() {
  if (loginOverlay) {
    loginOverlay.classList.add('hidden');
    loginOverlay.style.display = 'none';
  }
}

function registerUser(name, phone) {
  socket.emit('register', { name, phone });
}

function sendOtpFlow(phone) {
  generatedOtp = String(Math.floor(1000 + Math.random() * 9000));
  if (stepPhone) stepPhone.style.display = 'none';
  if (stepOtp) stepOtp.style.display = 'flex';
  if (loginSubtitle) loginSubtitle.textContent = `الرقم: ${phone}`;
  if (otpStatus) otpStatus.textContent = 'ثواني، في رمز هيتبعت على الرسائل...';

  setTimeout(() => {
    if (otpStatus) {
      otpStatus.textContent = `تم إرسال الرمز (تجريبي): ${generatedOtp}`;
    }
  }, 2000);
}

if (loginForm) {
  loginForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = (loginNameInput?.value || '').trim();
    const phone = (loginPhoneInput?.value || '').trim();
    if (!name || !phone) return;

    pendingUser = name;
    pendingPhone = phone;
    sendOtpFlow(phone);
  });
}

if (resendOtpBtn) {
  resendOtpBtn.addEventListener('click', () => {
    if (!pendingPhone) return;
    if (otpInput) otpInput.value = '';
    sendOtpFlow(pendingPhone);
  });
}

if (verifyOtpBtn) {
  verifyOtpBtn.addEventListener('click', () => {
    const entered = (otpInput?.value || '').trim();
    if (!entered) return;

    if (entered !== generatedOtp) {
      if (otpStatus) otpStatus.textContent = 'الرمز غلط، جرّب تاني.';
      return;
    }

    currentUser = pendingUser;
    currentPhone = pendingPhone;

    hideLogin();
    registerUser(currentUser, currentPhone);
    updateChatHeaderBadge();
  });
}

function getTime() {
  return new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
}

function appendMessage(data) {
  const div = document.createElement('div');
  const isMine =
    (data.senderPhone && normalizePhone(data.senderPhone) === normalizePhone(currentPhone)) ||
    (!data.senderPhone && data.author === currentUser);
  div.className = 'msg ' + (isMine ? 'mine' : 'other');

  let content = `<div class="msg-meta">${data.author} • ${data.time}</div>`;
  if (data.text) content += `<div>${data.text}</div>`;
  if (data.fileUrl) {
    if (data.fileUrl.match(/\.(jpg|jpeg|png|gif|webp)$/i)) {
      content += `<img src="${data.fileUrl}" alt="صورة" />`;
    } else if (data.fileUrl.match(/\.(webm|ogg|mp3|wav|m4a)$/i)) {
      content += `<audio controls src="${data.fileUrl}" style="max-width: 240px; height: 38px; margin-top: 6px;"></audio>`;
    } else {
      content += `<div><a href="${data.fileUrl}" target="_blank" style="color:inherit;text-decoration:underline;">فتح الملف المرفق</a></div>`;
    }
  }

  div.innerHTML = content;
  chatArea.appendChild(div);
  chatArea.scrollTop = chatArea.scrollHeight;
}

function emitMessagePayload(payload) {
  if (activeChatPhone) {
    socket.emit('private_message', {
      senderName: currentUser,
      senderPhone: currentPhone,
      targetPhone: activeChatPhone,
      text: payload.text || '',
      fileUrl: payload.fileUrl || '',
      time: payload.time || getTime()
    });
  } else {
    socket.emit('chat message', {
      author: currentUser,
      senderPhone: currentPhone,
      text: payload.text || '',
      fileUrl: payload.fileUrl || '',
      time: payload.time || getTime()
    });
  }
}

function renderStories() {
  storiesBar.innerHTML = '';
  if (stories.length === 0) {
    storiesBar.innerHTML = '<span style="font-size:0.8rem;opacity:0.6;">مفيش ستوريهات لسه...</span>';
    return;
  }
  stories.forEach((s) => {
    const chip = document.createElement('div');
    chip.className = 'story-chip';
    chip.textContent = `${s.author}: ${s.text}`;
    storiesBar.appendChild(chip);
  });
}

function renderOnlineUsers(list) {
  if (!onlineUsersList) return;
  onlineUsersList.innerHTML = '';

  const usersArr = (Array.isArray(list) ? list : [])
    .map((u) => (typeof u === 'string' ? { name: u, phone: u } : u))
    .filter((u) => u && (u.name || u.phone));

  if (usersArr.length === 0) {
    onlineUsersList.innerHTML = '<li style="opacity:0.7;font-size:0.9rem;">مفيش حد متصل دلوقتي.</li>';
    return;
  }

  usersArr.forEach((user) => {
    const li = document.createElement('li');
    li.className = 'online-user-item';
    li.style.cursor = 'pointer';
    const isSelf = normalizePhone(user.phone) === normalizePhone(currentPhone);
    li.innerHTML = `<span class="online-dot"></span><span>${user.name}${isSelf ? ' (أنت)' : ''}</span>`;

    li.addEventListener('click', () => {
      if (isSelf) return;
      activeChatPhone = normalizePhone(user.phone);
      activeChatName = user.name || user.phone;
      updateChatHeaderBadge();
      if (onlineModal) onlineModal.style.display = 'none';
      chatArea.innerHTML = '';
      socket.emit('join_private', {
        myPhone: currentPhone,
        targetPhone: activeChatPhone
      });
    });

    onlineUsersList.appendChild(li);
  });
}

socket.on('online users', (list) => {
  onlineUsersCache = Array.isArray(list) ? list : [];
  onlineCount.textContent = `${onlineUsersCache.length} متصل`;
  if (onlineModal && onlineModal.style.display === 'flex') {
    renderOnlineUsers(onlineUsersCache);
  }
});

if (onlineCount && onlineModal) {
  onlineCount.addEventListener('click', () => {
    renderOnlineUsers(onlineUsersCache);
    onlineModal.style.display = 'flex';
  });
}

if (closeOnlineBtn && onlineModal) {
  closeOnlineBtn.addEventListener('click', () => {
    onlineModal.style.display = 'none';
  });
}

if (onlineModal) {
  onlineModal.addEventListener('click', (e) => {
    if (e.target === onlineModal) {
      onlineModal.style.display = 'none';
    }
  });
}

socket.on('chat history', (history) => {
  if (activeChatPhone) return;
  chatArea.innerHTML = '';
  (history || []).forEach(appendMessage);
});

socket.on('chat message', (data) => {
  if (activeChatPhone) return;
  appendMessage(data);
});

socket.on('private_history', ({ targetPhone, messages }) => {
  if (normalizePhone(targetPhone) !== normalizePhone(activeChatPhone)) return;
  chatArea.innerHTML = '';
  (messages || []).forEach(appendMessage);
});

socket.on('private_message', (msg) => {
  if (!activeChatPhone) return;
  const me = normalizePhone(currentPhone);
  const target = normalizePhone(activeChatPhone);
  const sender = normalizePhone(msg.senderPhone);
  const receiver = normalizePhone(msg.targetPhone);

  const belongsToCurrentChat =
    (sender === me && receiver === target) || (sender === target && receiver === me);

  if (belongsToCurrentChat) {
    appendMessage(msg);
  }
});

socket.on('private_notification', (msg) => {
  const me = normalizePhone(currentPhone);
  if (normalizePhone(msg.targetPhone) !== me) return;
  if (normalizePhone(activeChatPhone) === normalizePhone(msg.senderPhone)) return;
  onlineCount.title = `رسالة خاصة جديدة من ${msg.author || msg.senderPhone}`;
});

socket.on('stories_history', (serverStories) => {
  stories = Array.isArray(serverStories) ? serverStories : [];
  renderStories();
});

socket.on('story_received', (story) => {
  stories.unshift(story);
  renderStories();
});

chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = messageInput.value.trim();
  if (!text) return;
  emitMessagePayload({ text, time: getTime() });
  messageInput.value = '';
});

fileInput.addEventListener('change', async () => {
  const file = fileInput.files[0];
  if (!file) return;
  const formData = new FormData();
  formData.append('file', file);
  const res = await fetch('/upload', { method: 'POST', body: formData });
  if (res.ok) {
    const { fileUrl } = await res.json();
    emitMessagePayload({ fileUrl, time: getTime() });
  }
  fileInput.value = '';
});

if (recordBtn) {
  recordBtn.addEventListener('click', async () => {
    if (!isRecording) {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
        alert('المتصفح لا يدعم التسجيل الصوتي على هذا الرابط (استخدم localhost أو HTTPS).');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : (MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : '');

        mediaRecorder = mimeType
          ? new MediaRecorder(stream, { mimeType })
          : new MediaRecorder(stream);
        audioChunks = [];

        mediaRecorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) audioChunks.push(e.data);
        };

        mediaRecorder.onerror = (e) => {
          console.error('MediaRecorder error:', e);
          alert('حصل خطأ أثناء التسجيل الصوتي.');
        };

        mediaRecorder.onstop = async () => {
          try {
            const actualType = mediaRecorder.mimeType || 'audio/webm';
            const ext = actualType.includes('mp4') ? 'm4a' : 'webm';
            const audioBlob = new Blob(audioChunks, { type: actualType });

            if (audioBlob.size > 0) {
              const formData = new FormData();
              formData.append('file', audioBlob, `voice-${Date.now()}.${ext}`);

              const res = await fetch('/upload', { method: 'POST', body: formData });
              if (res.ok) {
                const { fileUrl } = await res.json();
                emitMessagePayload({ fileUrl, time: getTime() });
              } else {
                alert('تعذر رفع الرسالة الصوتية.');
              }
            }
          } finally {
            stream.getTracks().forEach((track) => track.stop());
          }
        };

        mediaRecorder.start();
        isRecording = true;
        recordBtn.textContent = '⏹️';
        recordBtn.classList.add('recording');
      } catch (err) {
        console.error('Microphone error:', err);
        alert('تأكد من السماح للمتصفح باستخدام المايكروفون.');
      }
    } else if (mediaRecorder && mediaRecorder.state !== 'inactive') {
      mediaRecorder.stop();
      isRecording = false;
      recordBtn.textContent = '🎤';
      recordBtn.classList.remove('recording');
    }
  });
}

addStoryBtn.addEventListener('click', () => {
  const text = prompt('اكتب نص الستوري:');
  if (!text || !text.trim()) return;
  socket.emit('new_story', { author: currentUser, text: text.trim(), time: getTime() });
});
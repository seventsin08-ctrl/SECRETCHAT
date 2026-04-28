// ===== DOM ELEMENTS =====
const setupModal = document.getElementById('setupModal');
const nicknameInput = document.getElementById('nicknameInput');
const setupSubmitBtn = document.getElementById('setupSubmitBtn');
const codeModal = document.getElementById('codeModal');
const myCodeEl = document.getElementById('myCode');
const copyCodeBtn = document.getElementById('copyCodeBtn');
const friendCodeEl = document.getElementById('friendCode');
const connectBtn = document.getElementById('connectBtn');
const statusEl = document.getElementById('status');
const verifyModal = document.getElementById('verifyModal');
const verifyName = document.getElementById('verifyName');
const verifyYesBtn = document.getElementById('verifyYesBtn');
const verifyNoBtn = document.getElementById('verifyNoBtn');
const chatWindow = document.getElementById('chatWindow');
const messagesContainer = document.getElementById('messagesContainer');
const typingIndicator = document.getElementById('typingIndicator');
const messageInput = document.getElementById('messageInput');
const sendBtn = document.getElementById('sendBtn');
const attachBtn = document.getElementById('attachBtn');
const fileInput = document.getElementById('fileInput');
const chatName = document.getElementById('chatName');
const onlineStatus = document.getElementById('onlineStatus');
const exitChatBtn = document.getElementById('exitChatBtn');
const messageStatus = document.getElementById('messageStatus');
const deviceBtns = document.querySelectorAll('.device-btn');
const backToSetupBtn = document.getElementById('backToSetupBtn');

// ===== STATE =====
let peer = null;
let myNickname = localStorage.getItem('myNickname') || '';
let myDevice = localStorage.getItem('myDevice') || '';
const connections = {};
const conversations = {};
const pendingVerification = {};
let selectedContactId = null;
let currentConnection = null;
let typingTimeout = null;
let lastTypingTime = 0;

// ===== PEERJS CONFIG =====
const peerConfig = {
  host: '0.peerjs.com',
  port: 443,
  secure: true,
  path: '/',
  config: {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' },
      { urls: 'stun:stun3.l.google.com:19302' }
    ]
  }
};

// ===== SETUP FLOW =====
function showSetup() {
  setupModal.style.display = 'flex';
  nicknameInput.focus();
}

function selectDevice(device) {
  deviceBtns.forEach(btn => btn.classList.remove('active'));
  document.querySelector(`[data-device="${device}"]`).classList.add('active');
  myDevice = device;
  updateSetupButton();
}

function updateSetupButton() {
  const hasNickname = nicknameInput.value.trim().length > 0;
  const hasDevice = myDevice !== '';
  setupSubmitBtn.disabled = !(hasNickname && hasDevice);
}

function startChat() {
  myNickname = nicknameInput.value.trim() || 'Anon';
  localStorage.setItem('myNickname', myNickname);
  localStorage.setItem('myDevice', myDevice);
  setupModal.style.display = 'none';
  showCodeModal();
}

function showCodeModal() {
  codeModal.style.display = 'flex';
  createPeer();
}

function hideCodeModal() {
  codeModal.style.display = 'none';
}

function backToSetup() {
  if (peer && !peer.destroyed) {
    peer.destroy();
  }
  setupModal.style.display = 'flex';
  codeModal.style.display = 'none';
}

// ===== PEER CONNECTION =====
function createPeer() {
  const randomId = `secret-${Math.random().toString(36).slice(2, 10)}`;

  if (peer && !peer.destroyed) {
    peer.destroy();
  }

  peer = new Peer(randomId, peerConfig);

  peer.on('open', id => {
    myCodeEl.textContent = id;
    statusEl.textContent = '✓ Ready to connect';
  });

  peer.on('connection', conn => {
    const friendId = conn.peer;
    handleIncomingConnection(conn, friendId);
  });

  peer.on('error', error => {
    console.error('Peer error:', error);
    statusEl.textContent = '✗ Connection error';
  });
}

function handleIncomingConnection(conn, friendId) {
  if (connections[friendId]) {
    conn.close();
    return;
  }

  connections[friendId] = conn;
  let nicknameReceived = false;

  conn.on('data', (data) => {
    if (typeof data === 'string' && data.startsWith('NICKNAME:')) {
      if (!nicknameReceived) {
        nicknameReceived = true;
        const friendNickname = data.slice(9);
        addContact(friendId, friendNickname);
        showVerifyModal(friendNickname, friendId);
        pendingVerification[friendId] = true;
        
        setTimeout(() => {
          if (pendingVerification[friendId]) {
            acceptConnection(friendId);
          }
        }, 2000);
      }
      return;
    }

    if (typeof data === 'object' && data.type === 'MESSAGE') {
      appendMessage(friendId, data.text, 'peer', data.time);
      sendDeliveryStatus(conn, 'delivered');
      setTimeout(() => sendDeliveryStatus(conn, 'seen'), 500);
      return;
    }

    if (typeof data === 'object' && data.type === 'MEDIA') {
      appendMediaMessage(friendId, data, 'peer');
      sendDeliveryStatus(conn, 'delivered');
      return;
    }

    if (typeof data === 'object' && data.type === 'TYPING') {
      showTypingIndicator();
      return;
    }

    if (typeof data === 'object' && data.type === 'STATUS') {
      updateMessageStatus(data.msgId, data.status);
      return;
    }

    if (typeof data === 'object' && data.type === 'REACTION') {
      handleIncomingReaction(data.msgId, data.emoji);
      return;
    }

    if (typeof data === 'object' && data.type === 'ONLINE') {
      setOnlineStatus(true);
      return;
    }
  });

  conn.on('close', () => {
    delete connections[friendId];
    delete pendingVerification[friendId];
    if (selectedContactId === friendId) {
      setOnlineStatus(false);
    }
  });

  conn.on('error', error => {
    console.error('Connection error:', error);
  });
}

function connectToFriend(friendId) {
  if (!friendId) {
    statusEl.textContent = 'Paste a code first';
    return;
  }

  if (connections[friendId]) {
    acceptConnection(friendId);
    return;
  }

  statusEl.textContent = 'Connecting...';
  const conn = peer.connect(friendId, { reliable: true });

  if (!conn) {
    statusEl.textContent = 'Failed to connect';
    return;
  }

  connections[friendId] = conn;

  conn.on('open', () => {
    conn.send(`NICKNAME:${myNickname}`);
    addContact(friendId, 'Friend');
    showVerifyModal('Friend', friendId);
    pendingVerification[friendId] = true;
  });

  conn.on('data', (data) => {
    if (typeof data === 'string' && data.startsWith('NICKNAME:')) {
      const friendNickname = data.slice(9);
      conversations[friendId].nickname = friendNickname;
      updateContactUI(friendId);
      showVerifyModal(friendNickname, friendId);
      return;
    }

    if (typeof data === 'object' && data.type === 'MESSAGE') {
      appendMessage(friendId, data.text, 'peer', data.time);
      sendDeliveryStatus(conn, 'delivered');
      setTimeout(() => sendDeliveryStatus(conn, 'seen'), 500);
      return;
    }

    if (typeof data === 'object' && data.type === 'MEDIA') {
      appendMediaMessage(friendId, data, 'peer');
      sendDeliveryStatus(conn, 'delivered');
      return;
    }

    if (typeof data === 'object' && data.type === 'TYPING') {
      showTypingIndicator();
      return;
    }

    if (typeof data === 'object' && data.type === 'STATUS') {
      updateMessageStatus(data.msgId, data.status);
      return;
    }

    if (typeof data === 'object' && data.type === 'REACTION') {
      handleIncomingReaction(data.msgId, data.emoji);
      return;
    }

    if (typeof data === 'object' && data.type === 'ONLINE') {
      setOnlineStatus(true);
      return;
    }
  });

  conn.on('close', () => {
    delete connections[friendId];
    delete pendingVerification[friendId];
    if (selectedContactId === friendId) {
      setOnlineStatus(false);
    }
  });

  conn.on('error', error => {
    console.error('Connection error:', error);
    statusEl.textContent = 'Connection error';
  });

  setTimeout(() => {
    if (conn && !conn.open) {
      statusEl.textContent = 'Taking long... check code?';
    }
  }, 8000);
}

function acceptConnection(friendId) {
  if (!conversations[friendId]) return;

  hideVerifyModal();
  delete pendingVerification[friendId];
  const conn = connections[friendId];

  if (!conn || !conn.open) return;

  hideCodeModal();
  chatWindow.style.display = 'flex';
  selectedContactId = friendId;
  currentConnection = conn;
  chatName.textContent = conversations[friendId].nickname;
  setOnlineStatus(true);
  renderMessages(friendId);
  messageInput.focus();

  conn.send({ type: 'ONLINE' });
}

function rejectConnection(friendId) {
  hideVerifyModal();
  if (connections[friendId]) {
    connections[friendId].close();
    delete connections[friendId];
  }
  delete pendingVerification[friendId];
  const item = messagesContainer.querySelector(`[data-contact="${friendId}"]`);
  if (item) item.remove();
  delete conversations[friendId];
}

// ===== CONTACT MANAGEMENT =====
function addContact(id, nickname) {
  if (conversations[id]) return;
  conversations[id] = { nickname, messages: [] };
}

function updateContactUI(friendId) {
  // UI update if needed
}

// ===== MESSAGING =====
function renderMessages(id) {
  const contact = conversations[id];
  messagesContainer.innerHTML = '';

  if (!contact || !contact.messages.length) {
    messagesContainer.innerHTML = '<p style="color: #666; text-align: center;">Start a conversation...</p>';
    return;
  }

  contact.messages.forEach(msg => {
    if (msg.media) {
      appendMediaMessage(id, msg.media, msg.type, msg.id);
    } else {
      appendMessage(id, msg.text, msg.type, msg.time, msg.id, msg.status);
    }
  });

  messagesContainer.scrollTop = messagesContainer.scrollHeight;
}

function appendMessage(id, text, type, time, msgId, status) {
  if (!conversations[id]) addContact(id, '');
  
  const now = new Date();
  const displayTime = time || now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const uniqueId = msgId || `msg-${Date.now()}-${Math.random()}`;

  conversations[id].messages.push({ text, type, time: displayTime, id: uniqueId, status: status || 'sent', reactions: {} });

  if (selectedContactId === id) {
    const msgEl = document.createElement('div');
    msgEl.className = `message-item ${type}`;
    msgEl.id = uniqueId;

    const bubble = document.createElement('div');
    bubble.className = 'message-bubble';
    bubble.textContent = text;

    const meta = document.createElement('div');
    meta.className = 'message-meta';
    meta.innerHTML = `<span>${displayTime}</span>`;

    if (type === 'self') {
      const statusIcon = document.createElement('span');
      statusIcon.className = 'status-icon';
      statusIcon.textContent = status === 'sent' ? '✓' : status === 'delivered' ? '✓✓' : '✓✓';
      meta.appendChild(statusIcon);
    }

    // Add reaction overlay
    const reactionOverlay = document.createElement('div');
    reactionOverlay.className = 'reaction-overlay';
    const emojis = ['❤️', '👍', '😂', '😮', '😢', '😡'];
    emojis.forEach(emoji => {
      const btn = document.createElement('button');
      btn.className = 'reaction-btn';
      btn.textContent = emoji;
      btn.addEventListener('click', () => sendReaction(uniqueId, emoji));
      reactionOverlay.appendChild(btn);
    });

    const reactionsDiv = document.createElement('div');
    reactionsDiv.className = 'message-reactions';
    reactionsDiv.id = `reactions-${uniqueId}`;

    msgEl.appendChild(reactionOverlay);
    msgEl.appendChild(bubble);
    msgEl.appendChild(meta);
    msgEl.appendChild(reactionsDiv);
    messagesContainer.appendChild(msgEl);
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
  }
}

function appendMediaMessage(id, data, type, msgId) {
  if (!conversations[id]) addContact(id, '');

  const uniqueId = msgId || `media-${Date.now()}-${Math.random()}`;
  const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  conversations[id].messages.push({ media: data, type, time, id: uniqueId, reactions: {} });

  if (selectedContactId === id) {
    const msgEl = document.createElement('div');
    msgEl.className = `message-item ${type}`;
    msgEl.id = uniqueId;

    const bubble = document.createElement('div');
    bubble.className = 'message-bubble';

    if (data.mediaType === 'image') {
      const img = document.createElement('img');
      img.src = data.url;
      img.className = 'message-media';
      bubble.appendChild(img);
    } else if (data.mediaType === 'audio') {
      const audio = document.createElement('audio');
      audio.src = data.url;
      audio.controls = true;
      audio.style.maxWidth = '300px';
      bubble.appendChild(audio);
    } else if (data.mediaType === 'video') {
      const video = document.createElement('video');
      video.src = data.url;
      video.controls = true;
      video.className = 'message-media';
      bubble.appendChild(video);
    } else {
      const link = document.createElement('a');
      link.href = data.url;
      link.download = data.name;
      link.textContent = `📄 ${data.name}`;
      link.style.color = '#4ade80';
      bubble.appendChild(link);
    }

    const meta = document.createElement('div');
    meta.className = 'message-meta';
    meta.innerHTML = `<span>${time}</span>`;

    // Add reaction overlay
    const reactionOverlay = document.createElement('div');
    reactionOverlay.className = 'reaction-overlay';
    const emojis = ['❤️', '👍', '😂', '😮', '😢', '😡'];
    emojis.forEach(emoji => {
      const btn = document.createElement('button');
      btn.className = 'reaction-btn';
      btn.textContent = emoji;
      btn.addEventListener('click', () => sendReaction(uniqueId, emoji));
      reactionOverlay.appendChild(btn);
    });

    const reactionsDiv = document.createElement('div');
    reactionsDiv.className = 'message-reactions';
    reactionsDiv.id = `reactions-${uniqueId}`;

    msgEl.appendChild(reactionOverlay);
    msgEl.appendChild(bubble);
    msgEl.appendChild(meta);
    msgEl.appendChild(reactionsDiv);
    messagesContainer.appendChild(msgEl);
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
  }
}

function sendReaction(msgId, emoji) {
  if (!currentConnection || !currentConnection.open) return;

  const msg = conversations[selectedContactId].messages.find(m => m.id === msgId);
  if (!msg) return;

  // Add reaction locally
  if (!msg.reactions[emoji]) {
    msg.reactions[emoji] = 0;
  }
  msg.reactions[emoji]++;

  updateReactionDisplay(msgId);

  // Send reaction to peer
  currentConnection.send({
    type: 'REACTION',
    msgId,
    emoji
  });
}

function updateReactionDisplay(msgId) {
  const msg = conversations[selectedContactId].messages.find(m => m.id === msgId);
  if (!msg) return;

  const reactionsDiv = document.getElementById(`reactions-${msgId}`);
  if (!reactionsDiv) return;

  reactionsDiv.innerHTML = '';
  Object.entries(msg.reactions).forEach(([emoji, count]) => {
    if (count > 0) {
      const chip = document.createElement('div');
      chip.className = 'reaction-chip';
      chip.innerHTML = `${emoji} <span class="count">${count}</span>`;
      reactionsDiv.appendChild(chip);
    }
  });
}

function handleIncomingReaction(msgId, emoji) {
  const msg = conversations[selectedContactId].messages.find(m => m.id === msgId);
  if (!msg) return;

  if (!msg.reactions[emoji]) {
    msg.reactions[emoji] = 0;
  }
  msg.reactions[emoji]++;

  updateReactionDisplay(msgId);
}

function sendMessage(text) {
  if (!text || !selectedContactId || !currentConnection) return;

  const now = new Date();
  const time = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const msgId = `msg-${Date.now()}-${Math.random()}`;

  appendMessage(selectedContactId, text, 'self', time, msgId, 'sent');

  currentConnection.send({
    type: 'MESSAGE',
    text,
    time,
    id: msgId
  });

  messageInput.value = '';
  updateMessageStatus(msgId, 'sent');
}

function sendMediaMessage(file) {
  if (!selectedContactId || !currentConnection) return;

  const reader = new FileReader();
  let mediaType = 'file';
  let fileName = file.name;

  if (file.type.startsWith('image/')) mediaType = 'image';
  else if (file.type.startsWith('audio/')) mediaType = 'audio';
  else if (file.type.startsWith('video/')) mediaType = 'video';

  reader.onload = (e) => {
    const url = e.target.result;
    const msgId = `media-${Date.now()}-${Math.random()}`;

    appendMediaMessage(selectedContactId, {
      mediaType,
      url,
      name: fileName
    }, 'self', msgId);

    currentConnection.send({
      type: 'MEDIA',
      mediaType,
      url,
      name: fileName,
      id: msgId
    });

    updateMessageStatus(msgId, 'sent');
  };

  reader.readAsDataURL(file);
}

function showTypingIndicator() {
  typingIndicator.style.display = 'flex';
  messagesContainer.scrollTop = messagesContainer.scrollHeight;
  
  if (typingTimeout) clearTimeout(typingTimeout);
  typingTimeout = setTimeout(() => {
    typingIndicator.style.display = 'none';
  }, 3000);
}

function sendTypingIndicator() {
  if (!currentConnection || !currentConnection.open) return;

  const now = Date.now();
  if (now - lastTypingTime < 1000) return;

  lastTypingTime = now;
  currentConnection.send({ type: 'TYPING' });
}

function updateMessageStatus(msgId, status) {
  const msgEl = document.getElementById(msgId);
  if (!msgEl) return;

  const statusIcon = msgEl.querySelector('.status-icon');
  if (statusIcon) {
    if (status === 'sent') statusIcon.textContent = '✓';
    else if (status === 'delivered') statusIcon.textContent = '✓✓';
    else if (status === 'seen') statusIcon.textContent = '✓✓';
  }
}

function sendDeliveryStatus(conn, status) {
  if (!conn || !conn.open) return;
  conn.send({ type: 'STATUS', status, msgId: Date.now() });
}

function setOnlineStatus(isOnline) {
  onlineStatus.classList.toggle('offline', !isOnline);
  onlineStatus.textContent = isOnline ? '●' : '●';
}

function showVerifyModal(friendNickname, friendId) {
  verifyName.textContent = friendNickname;
  verifyModal.dataset.friendId = friendId;
  verifyModal.style.display = 'flex';
}

function hideVerifyModal() {
  verifyModal.style.display = 'none';
}

function exitChat() {
  if (currentConnection) {
    currentConnection.close();
  }
  chatWindow.style.display = 'none';
  showCodeModal();
  selectedContactId = null;
  currentConnection = null;
}

// ===== EVENT LISTENERS =====
deviceBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    selectDevice(btn.dataset.device);
  });
});

nicknameInput.addEventListener('input', updateSetupButton);
nicknameInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !setupSubmitBtn.disabled) {
    startChat();
  }
});

setupSubmitBtn.addEventListener('click', startChat);
backToSetupBtn.addEventListener('click', backToSetup);

copyCodeBtn.addEventListener('click', () => {
  const code = myCodeEl.textContent;
  navigator.clipboard.writeText(code).then(() => {
    statusEl.textContent = '✓ Copied!';
    setTimeout(() => {
      statusEl.textContent = '✓ Ready to connect';
    }, 2000);
  });
});

connectBtn.addEventListener('click', () => {
  const code = friendCodeEl.value.trim();
  connectToFriend(code);
  friendCodeEl.value = '';
});

verifyYesBtn.addEventListener('click', () => {
  const friendId = verifyModal.dataset.friendId;
  acceptConnection(friendId);
});

verifyNoBtn.addEventListener('click', () => {
  const friendId = verifyModal.dataset.friendId;
  rejectConnection(friendId);
});

sendBtn.addEventListener('click', () => {
  const text = messageInput.value.trim();
  if (text) {
    sendMessage(text);
  }
});

messageInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    sendBtn.click();
  }
});

messageInput.addEventListener('input', () => {
  if (messageInput.value.trim()) {
    sendTypingIndicator();
  }
});

attachBtn.addEventListener('click', () => {
  fileInput.click();
});

fileInput.addEventListener('change', (e) => {
  if (e.target.files.length > 0) {
    Array.from(e.target.files).forEach(file => {
      sendMediaMessage(file);
    });
    fileInput.value = '';
  }
});

exitChatBtn.addEventListener('click', exitChat);

// ===== INIT =====
window.addEventListener('load', () => {
  if (!myNickname || !myDevice) {
    showSetup();
  } else {
    showCodeModal();
  }
});

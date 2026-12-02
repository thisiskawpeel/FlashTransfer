// FlashTransfer - P2P File Sharing Application

// Global State
let selectedFiles = [];
let roomCode = null;
let peerConnection = null;
let dataChannel = null;
let ws = null;
let isSender = false;
let transferInProgress = false;

// Configuration
const CHUNK_SIZE = 16 * 1024; // 16 KB
const BUFFER_THRESHOLD = 512 * 1024; // 512 KB
const STUN_SERVER = 'stun:stun.l.google.com:19302';

// Initialize on page load
document.addEventListener('DOMContentLoaded', () => {
    initializeUI();
    checkURLParams();
});

// UI Initialization
function initializeUI() {
    // Mode toggle buttons
    document.querySelectorAll('.toggle-btn').forEach(btn => {
        btn.addEventListener('click', () => switchMode(btn.dataset.mode));
    });

    // File drop zone
    const dropZone = document.getElementById('dropZone');
    const fileInput = document.getElementById('fileInput');

    dropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropZone.classList.add('drag-over');
    });

    dropZone.addEventListener('dragleave', () => {
        dropZone.classList.remove('drag-over');
    });

    dropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropZone.classList.remove('drag-over');
        handleFiles(e.dataTransfer.files);
    });

    fileInput.addEventListener('change', (e) => {
        handleFiles(e.target.files);
    });

    // Room code input
    const roomCodeInput = document.getElementById('roomCodeInput');
    roomCodeInput.addEventListener('input', (e) => {
        e.target.value = e.target.value.toUpperCase().replace(/[^A-F0-9]/g, '');
    });
}

// Switch between Send and Receive modes
function switchMode(mode) {
    // Update toggle buttons
    document.querySelectorAll('.toggle-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.mode === mode);
    });

    // Update panels
    document.getElementById('sendPanel').classList.toggle('active', mode === 'send');
    document.getElementById('receivePanel').classList.toggle('active', mode === 'receive');

    // Reset state
    if (mode === 'receive') {
        resetReceiverState();
    }
}

// Handle selected files
function handleFiles(files) {
    selectedFiles = Array.from(files).filter((file, index, self) => {
        return self.findIndex(f => 
            f.name === file.name && 
            f.size === file.size && 
            f.lastModified === file.lastModified
        ) === index;
    });

    updateFileList();
}

// Update file list display
function updateFileList() {
    const fileList = document.getElementById('fileList');
    const fileItems = document.getElementById('fileItems');
    const dropZone = document.getElementById('dropZone');

    if (selectedFiles.length === 0) {
        fileList.style.display = 'none';
        dropZone.style.display = 'block';
        return;
    }

    fileList.style.display = 'block';
    dropZone.style.display = 'none';

    fileItems.innerHTML = selectedFiles.map(file => `
        <div class="file-preview" style="margin-bottom: 0.5rem;">
            <span class="preview-icon">📄</span>
            <div class="preview-info">
                <span class="preview-name">${file.name}</span>
                <span class="preview-size">${formatFileSize(file.size)}</span>
            </div>
        </div>
    `).join('');
}

// Clear selected files
function clearFiles() {
    selectedFiles = [];
    document.getElementById('fileInput').value = '';
    updateFileList();
}

// Format file size
function formatFileSize(bytes) {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

// Generate random room code
function generateRoomCode() {
    const chars = 'ABCDEF0123456789';
    let code = '';
    for (let i = 0; i < 8; i++) {
        code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
}

// Create sharing room
async function createRoom() {
    if (selectedFiles.length === 0) {
        alert('Please select files first!');
        return;
    }

    roomCode = generateRoomCode();
    isSender = true;

    // Show step 2
    document.getElementById('step1').style.display = 'none';
    document.getElementById('step2').style.display = 'block';

    // Display room code
    document.getElementById('roomCode').textContent = roomCode;

    // Generate QR code
    const qrContainer = document.getElementById('qrcode');
    qrContainer.innerHTML = '';
    new QRCode(qrContainer, {
        text: window.location.origin + '?join=' + roomCode,
        width: 200,
        height: 200,
        colorDark: '#0f172a',
        colorLight: '#ffffff'
    });

    // Connect to signaling server
    connectToSignalingServer();
}

// Join existing room
function joinRoom() {
    const code = document.getElementById('roomCodeInput').value.trim().toUpperCase();
    
    if (code.length !== 8) {
        alert('Please enter a valid 8-character room code');
        return;
    }

    roomCode = code;
    isSender = false;

    // Show receiving step 2
    document.getElementById('recvStep1').style.display = 'none';
    document.getElementById('recvStep2').style.display = 'block';

    // Connect to signaling server
    connectToSignalingServer();
}

// Connect to WebSocket signaling server
function connectToSignalingServer() {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws`;

    ws = new WebSocket(wsUrl);

    ws.onopen = () => {
        console.log('Connected to signaling server');
        
        if (isSender) {
            ws.send(JSON.stringify({
                type: 'create-room',
                roomCode: roomCode
            }));
        } else {
            ws.send(JSON.stringify({
                type: 'join-room',
                roomCode: roomCode
            }));
        }
    };

    ws.onmessage = (event) => {
        const message = JSON.parse(event.data);
        handleSignalingMessage(message);
    };

    ws.onerror = (error) => {
        console.error('WebSocket error:', error);
        alert('Connection error. Please try again.');
    };

    ws.onclose = () => {
        console.log('Disconnected from signaling server');
    };
}

// Handle signaling messages
async function handleSignalingMessage(message) {
    console.log('Received message:', message.type);

    switch (message.type) {
        case 'room-created':
            console.log('Room created successfully');
            break;

        case 'joined':
            console.log('Joined room successfully');
            break;

        case 'peer-joined':
            if (isSender) {
                await createPeerConnection();
            }
            break;

        case 'offer':
            await handleOffer(message.offer);
            break;

        case 'answer':
            await handleAnswer(message.answer);
            break;

        case 'ice':
            await handleIceCandidate(message.candidate);
            break;

        case 'error':
            alert('Error: ' + message.message);
            break;

        case 'peer-left':
            alert('Peer disconnected');
            resetConnection();
            break;
    }
}

// Create WebRTC peer connection
async function createPeerConnection() {
    const config = {
        iceServers: [
            { urls: STUN_SERVER }
        ]
    };

    peerConnection = new RTCPeerConnection(config);

    // Create data channel
    dataChannel = peerConnection.createDataChannel('flashtransfer', {
        ordered: true,
        binaryType: 'arraybuffer'
    });

    setupDataChannel(dataChannel);

    // ICE candidate handling
    peerConnection.onicecandidate = (event) => {
        if (event.candidate) {
            ws.send(JSON.stringify({
                type: 'ice',
                candidate: event.candidate,
                roomCode: roomCode
            }));
        }
    };

    // Connection state monitoring
    peerConnection.onconnectionstatechange = () => {
        console.log('Connection state:', peerConnection.connectionState);
        
        if (peerConnection.connectionState === 'connected') {
            if (isSender) {
                startFileTransfer();
            }
        } else if (peerConnection.connectionState === 'failed' || 
                   peerConnection.connectionState === 'disconnected') {
            alert('Connection failed or lost');
            resetConnection();
        }
    };

    // Create and send offer
    const offer = await peerConnection.createOffer();
    await peerConnection.setLocalDescription(offer);

    ws.send(JSON.stringify({
        type: 'offer',
        offer: offer,
        roomCode: roomCode
    }));
}

// Handle incoming offer
async function handleOffer(offer) {
    const config = {
        iceServers: [
            { urls: STUN_SERVER }
        ]
    };

    peerConnection = new RTCPeerConnection(config);

    // Handle incoming data channel
    peerConnection.ondatachannel = (event) => {
        dataChannel = event.channel;
        setupDataChannel(dataChannel);
    };

    // ICE candidate handling
    peerConnection.onicecandidate = (event) => {
        if (event.candidate) {
            ws.send(JSON.stringify({
                type: 'ice',
                candidate: event.candidate,
                roomCode: roomCode
            }));
        }
    };

    // Connection state monitoring
    peerConnection.onconnectionstatechange = () => {
        console.log('Connection state:', peerConnection.connectionState);
        
        if (peerConnection.connectionState === 'connected') {
            // Ready to receive files
        } else if (peerConnection.connectionState === 'failed' || 
                   peerConnection.connectionState === 'disconnected') {
            alert('Connection failed or lost');
            resetConnection();
        }
    };

    await peerConnection.setRemoteDescription(new RTCSessionDescription(offer));
    const answer = await peerConnection.createAnswer();
    await peerConnection.setLocalDescription(answer);

    ws.send(JSON.stringify({
        type: 'answer',
        answer: answer,
        roomCode: roomCode
    }));
}

// Handle incoming answer
async function handleAnswer(answer) {
    await peerConnection.setRemoteDescription(new RTCSessionDescription(answer));
}

// Handle ICE candidates
async function handleIceCandidate(candidate) {
    await peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
}

// Setup data channel handlers
function setupDataChannel(channel) {
    channel.onopen = () => {
        console.log('Data channel opened');
        
        if (!isSender) {
            // Receiver ready
        }
    };

    channel.onmessage = async (event) => {
        if (typeof event.data === 'string') {
            await handleDataMessage(JSON.parse(event.data));
        } else {
            // Binary data - file chunk
            receiveFileChunk(event.data);
        }
    };

    channel.onclose = () => {
        console.log('Data channel closed');
    };

    channel.onerror = (error) => {
        console.error('Data channel error:', error);
    };
}

// Handle data channel messages
async function handleDataMessage(message) {
    console.log('Data message:', message.type);

    switch (message.type) {
        case 'request':
            // Sender requesting to send files
            showIncomingFiles(message.files);
            break;

        case 'accepted':
            // Receiver accepted transfer
            document.getElementById('step2').style.display = 'none';
            document.getElementById('step3').style.display = 'block';
            await transferFiles();
            break;

        case 'rejected':
            alert('Receiver declined the transfer');
            resetConnection();
            break;

        case 'file-start':
            // Start of new file
            currentReceivingFile = {
                name: message.name,
                size: message.size,
                chunks: [],
                received: 0
            };
            updateReceiveProgress();
            break;

        case 'file-end':
            // End of file
            completeFileDownload();
            break;

        case 'complete':
            // All files transferred
            alert('All files transferred successfully!');
            resetConnection();
            break;
    }
}

// Show incoming files to receiver
function showIncomingFiles(files) {
    const previewName = document.getElementById('previewFileName');
    const previewSize = document.getElementById('previewFileSize');
    
    if (files && files.length > 0) {
        previewName.textContent = files[0].name;
        previewSize.textContent = formatFileSize(files[0].size);
    }
}

// Accept file transfer
function acceptTransfer() {
    document.getElementById('recvStep2').style.display = 'none';
    document.getElementById('recvStep3').style.display = 'block';

    dataChannel.send(JSON.stringify({
        type: 'accepted'
    }));
}

// Reject file transfer
function rejectTransfer() {
    dataChannel.send(JSON.stringify({
        type: 'rejected'
    }));
    resetConnection();
}

// Start file transfer (sender)
async function startFileTransfer() {
    // Update UI
    document.getElementById('step2').style.display = 'none';
    document.getElementById('step3').style.display = 'block';

    // Send file metadata request
    const fileInfo = selectedFiles.map(f => ({
        name: f.name,
        size: f.size,
        lastModified: f.lastModified
    }));

    dataChannel.send(JSON.stringify({
        type: 'request',
        files: fileInfo
    }));
}

// Transfer files in chunks
async function transferFiles() {
    transferInProgress = true;

    for (let fileIndex = 0; fileIndex < selectedFiles.length; fileIndex++) {
        const file = selectedFiles[fileIndex];
        
        // Update UI
        document.getElementById('currentFileName').textContent = file.name;
        document.getElementById('currentFileSize').textContent = formatFileSize(file.size);

        // Send file start message
        dataChannel.send(JSON.stringify({
            type: 'file-start',
            name: file.name,
            size: file.size
        }));

        // Read and send file in chunks
        const arrayBuffer = await file.arrayBuffer();
        let offset = 0;

        while (offset < arrayBuffer.byteLength) {
            // Wait if buffer is too full
            while (dataChannel.bufferedAmount > BUFFER_THRESHOLD) {
                await new Promise(resolve => setTimeout(resolve, 100));
            }

            const chunk = arrayBuffer.slice(offset, offset + CHUNK_SIZE);
            dataChannel.send(chunk);
            
            offset += CHUNK_SIZE;
            
            // Update progress
            const progress = Math.round((offset / arrayBuffer.byteLength) * 100);
            updateSendProgress(progress);
        }

        // Send file end message
        dataChannel.send(JSON.stringify({
            type: 'file-end'
        }));
    }

    // Send completion message
    dataChannel.send(JSON.stringify({
        type: 'complete'
    }));

    transferInProgress = false;
    alert('All files sent successfully!');
}

// Update sender progress
function updateSendProgress(percent) {
    document.getElementById('progressFill').style.width = percent + '%';
    document.getElementById('progressPercent').textContent = percent + '%';
}

// Receive file chunk
let currentReceivingFile = null;

function receiveFileChunk(chunk) {
    if (!currentReceivingFile) return;

    currentReceivingFile.chunks.push(chunk);
    currentReceivingFile.received += chunk.byteLength;

    // Update progress
    const progress = Math.round((currentReceivingFile.received / currentReceivingFile.size) * 100);
    updateReceiveProgress(progress);
}

// Update receiver progress
function updateReceiveProgress(percent = 0) {
    if (!currentReceivingFile) return;

    document.getElementById('recvFileName').textContent = currentReceivingFile.name;
    document.getElementById('recvFileSize').textContent = formatFileSize(currentReceivingFile.size);
    document.getElementById('recvProgressFill').style.width = percent + '%';
    document.getElementById('recvProgressPercent').textContent = percent + '%';
}

// Complete file download
function completeFileDownload() {
    if (!currentReceivingFile) return;

    // Assemble blob
    const blob = new Blob(currentReceivingFile.chunks);
    const url = URL.createObjectURL(blob);

    // Trigger download
    const a = document.createElement('a');
    a.href = url;
    a.download = currentReceivingFile.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);

    // Cleanup
    setTimeout(() => URL.revokeObjectURL(url), 60000);

    // Reset for next file
    currentReceivingFile = null;
}

// Copy room code to clipboard
function copyRoomCode() {
    const code = document.getElementById('roomCode').textContent;
    navigator.clipboard.writeText(code).then(() => {
        alert('Room code copied to clipboard!');
    }).catch(err => {
        console.error('Failed to copy:', err);
    });
}

// Check URL parameters for auto-join
function checkURLParams() {
    const params = new URLSearchParams(window.location.search);
    const joinCode = params.get('join');

    if (joinCode) {
        document.getElementById('roomCodeInput').value = joinCode;
        switchMode('receive');
    }
}

// Reset connection state
function resetConnection() {
    if (dataChannel) {
        dataChannel.close();
        dataChannel = null;
    }

    if (peerConnection) {
        peerConnection.close();
        peerConnection = null;
    }

    if (ws) {
        ws.close();
        ws = null;
    }

    transferInProgress = false;
    currentReceivingFile = null;
}

// Reset receiver state
function resetReceiverState() {
    document.getElementById('recvStep1').style.display = 'block';
    document.getElementById('recvStep2').style.display = 'none';
    document.getElementById('recvStep3').style.display = 'none';
    document.getElementById('roomCodeInput').value = '';
    resetConnection();
}
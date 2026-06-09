// DOM Elements
const editor = document.getElementById('editor');
const filenameInput = document.getElementById('filename-input');
const fileSelector = document.getElementById('file-selector');
const btnNew = document.getElementById('btn-new');
const btnOpen = document.getElementById('btn-open');
const btnSave = document.getElementById('btn-save');
const btnClear = document.getElementById('btn-clear');
const btnTheme = document.getElementById('btn-theme');
const themeIconSun = document.getElementById('theme-icon-sun');
const themeIconMoon = document.getElementById('theme-icon-moon');
const statWords = document.getElementById('stat-words');
const statChars = document.getElementById('stat-chars');
const statLines = document.getElementById('stat-lines');
const statReadTime = document.getElementById('stat-readtime');
const autosaveBadge = document.getElementById('autosave-badge');
const toastContainer = document.getElementById('toast-container');

// Custom Modal Elements
const confirmModal = document.getElementById('confirm-modal');
const modalTitle = document.getElementById('modal-title');
const modalMessage = document.getElementById('modal-message');
const modalCancelBtn = document.getElementById('modal-cancel-btn');
const modalConfirmBtn = document.getElementById('modal-confirm-btn');

// App State
let isDirty = false;
let currentModalCallback = null;
let autosaveTimeout = null;

// Initialize App
document.addEventListener('DOMContentLoaded', () => {
  setupTheme();
  loadDraft();
  updateStats();
  setupEventListeners();
});

// Setup Listeners
function setupEventListeners() {
  // Text editor input changes
  editor.addEventListener('input', () => {
    isDirty = true;
    updateStats();
    triggerAutosave();
  });

  // Filename input changes
  filenameInput.addEventListener('input', () => {
    isDirty = true;
    triggerAutosave();
  });

  // Button Events
  btnNew.addEventListener('click', handleNewFile);
  btnOpen.addEventListener('click', handleOpenFile);
  btnSave.addEventListener('click', handleSaveFile);
  btnClear.addEventListener('click', handleClearEditor);
  btnTheme.addEventListener('click', toggleTheme);

  // File Selector change (after clicking Open and selecting a file)
  fileSelector.addEventListener('change', parseOpenedFile);

  // Modal actions
  modalCancelBtn.addEventListener('click', hideModal);
  modalConfirmBtn.addEventListener('click', () => {
    if (currentModalCallback) {
      currentModalCallback();
    }
    hideModal();
  });

  // Global Keyboard Shortcuts
  window.addEventListener('keydown', (e) => {
    // Ctrl + S (Save)
    if ((e.ctrlKey || e.metaKey) && e.key === 's') {
      e.preventDefault();
      handleSaveFile();
    }
    // Ctrl + O (Open)
    if ((e.ctrlKey || e.metaKey) && e.key === 'o') {
      e.preventDefault();
      handleOpenFile();
    }
    // Ctrl + N (New)
    if ((e.ctrlKey || e.metaKey) && e.key === 'n') {
      e.preventDefault();
      handleNewFile();
    }
  });
}

// -------------------------------------------------------------
// TEXT STATS FUNCTIONS
// -------------------------------------------------------------
function updateStats() {
  const text = editor.value;
  
  // Calculate character count
  const charCount = text.length;
  statChars.textContent = charCount;

  // Calculate word count
  // Trim and split by whitespace, filter empty values
  const words = text.trim().split(/\s+/).filter(word => word.length > 0);
  const wordCount = words.length;
  statWords.textContent = wordCount;

  // Calculate line count (1 if empty, otherwise count lines)
  const lineCount = text === '' ? 1 : text.split('\n').length;
  statLines.textContent = lineCount;

  // Estimate reading time (Average 200 Words Per Minute)
  const readingTime = Math.ceil(wordCount / 200);
  statReadTime.textContent = wordCount === 0 ? '0 min' : `${readingTime} min`;
}

// -------------------------------------------------------------
// WORKFLOW HANDLERS
// -------------------------------------------------------------

// CREATE NEW FILE
function handleNewFile() {
  const action = () => {
    editor.value = '';
    filenameInput.value = 'untitled.txt';
    isDirty = false;
    updateStats();
    clearLocalStorageDraft();
    showToast('Created new empty file', 'success');
  };

  // If there are unsaved changes, prompt before resetting
  if (isDirty && editor.value.trim().length > 0) {
    showConfirmModal(
      'Create New File',
      'You have unsaved work in the current editor. Creating a new file will discard all unsaved changes. Proceed?',
      action
    );
  } else {
    action();
  }
}

// OPEN LOCAL FILE
function handleOpenFile() {
  const triggerPicker = () => {
    fileSelector.value = ''; // Reset file input selection
    fileSelector.click();
  };

  if (isDirty && editor.value.trim().length > 0) {
    showConfirmModal(
      'Open File',
      'Opening a new file will overwrite your unsaved edits. Are you sure you want to proceed?',
      triggerPicker
    );
  } else {
    triggerPicker();
  }
}

// Process the selected file
function parseOpenedFile(event) {
  const file = event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  
  reader.onload = (e) => {
    editor.value = e.target.result;
    filenameInput.value = file.name;
    isDirty = false;
    updateStats();
    triggerAutosave();
    showToast(`Successfully opened "${file.name}"`, 'success');
  };

  reader.onerror = () => {
    showToast('Failed to read file. Please try again.', 'error');
  };

  reader.readAsText(file);
}

// SAVE AS LOCAL TXT FILE
function handleSaveFile() {
  const text = editor.value;
  let filename = filenameInput.value.trim();
  
  // Basic validation on filename
  if (!filename) {
    filename = 'untitled.txt';
    filenameInput.value = filename;
  }
  
  // Append .txt if no extension exists
  if (!filename.includes('.')) {
    filename += '.txt';
    filenameInput.value = filename;
  }

  try {
    // Generate text blob and trigger file download
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const blobUrl = URL.createObjectURL(blob);
    
    const downloadLink = document.createElement('a');
    downloadLink.href = blobUrl;
    downloadLink.download = filename;
    
    document.body.appendChild(downloadLink);
    downloadLink.click();
    document.body.removeChild(downloadLink);
    
    // Cleanup URL
    URL.revokeObjectURL(blobUrl);
    
    isDirty = false;
    showToast(`Saved file: ${filename}`, 'success');
  } catch (error) {
    console.error('Save failed', error);
    showToast('Failed to save file. Browser permissions issue?', 'error');
  }
}

// CLEAR ALL EDITOR TEXT
function handleClearEditor() {
  const action = () => {
    editor.value = '';
    isDirty = true;
    updateStats();
    triggerAutosave();
    showToast('Editor cleared', 'success');
  };

  if (editor.value.length > 0) {
    showConfirmModal(
      'Clear Editor',
      'Are you sure you want to delete all text currently in the editor?',
      action
    );
  } else {
    showToast('Editor is already empty', 'success');
  }
}

// -------------------------------------------------------------
// AUTOSAVE / LOCAL STORAGE SYSTEM
// -------------------------------------------------------------
function triggerAutosave() {
  // Clear any pending autosave timers
  if (autosaveTimeout) clearTimeout(autosaveTimeout);
  
  // Show visual hint that saving is starting
  autosaveBadge.classList.add('saving');

  // Trigger autosave after 800ms of inactivity
  autosaveTimeout = setTimeout(() => {
    try {
      localStorage.setItem('zenwrite_draft_text', editor.value);
      localStorage.setItem('zenwrite_draft_filename', filenameInput.value);
      
      setTimeout(() => {
        autosaveBadge.classList.remove('saving');
      }, 300);
    } catch (e) {
      console.error('LocalStorage write failed:', e);
    }
  }, 800);
}

function loadDraft() {
  try {
    const draftText = localStorage.getItem('zenwrite_draft_text');
    const draftFilename = localStorage.getItem('zenwrite_draft_filename');
    
    if (draftText !== null) {
      editor.value = draftText;
      if (draftText.trim().length > 0) {
        isDirty = true; // Recovered text might be unsaved as a physical download
      }
    }
    
    if (draftFilename !== null && draftFilename.trim() !== '') {
      filenameInput.value = draftFilename;
    }
  } catch (e) {
    console.error('LocalStorage read failed:', e);
  }
}

function clearLocalStorageDraft() {
  try {
    localStorage.removeItem('zenwrite_draft_text');
    localStorage.removeItem('zenwrite_draft_filename');
  } catch (e) {
    console.error('LocalStorage clear failed:', e);
  }
}

// -------------------------------------------------------------
// THEME SWITCHER
// -------------------------------------------------------------
function setupTheme() {
  const savedTheme = localStorage.getItem('zenwrite_theme');
  const systemPrefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  
  // If user has saved theme, use it. Otherwise use system preferences.
  if (savedTheme === 'light') {
    applyTheme('light');
  } else if (savedTheme === 'dark') {
    applyTheme('dark');
  } else if (systemPrefersDark) {
    applyTheme('dark');
  } else {
    applyTheme('light');
  }
}

function toggleTheme() {
  const currentTheme = document.documentElement.getAttribute('data-theme');
  const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
  applyTheme(newTheme);
  localStorage.setItem('zenwrite_theme', newTheme);
  showToast(`Switched to ${newTheme} theme`, 'success');
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  
  if (theme === 'dark') {
    themeIconSun.style.display = 'block';
    themeIconMoon.style.display = 'none';
  } else {
    themeIconSun.style.display = 'none';
    themeIconMoon.style.display = 'block';
  }
}

// -------------------------------------------------------------
// TOAST NOTIFICATIONS
// -------------------------------------------------------------
function showToast(message, type = 'success') {
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  
  // Select icon based on toast type
  let iconSvg = '';
  if (type === 'success') {
    iconSvg = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
        <polyline points="22 4 12 14.01 9 11.01"></polyline>
      </svg>
    `;
  } else {
    iconSvg = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="12" r="10"></circle>
        <line x1="12" y1="8" x2="12" y2="12"></line>
        <line x1="12" y1="16" x2="12.01" y2="16"></line>
      </svg>
    `;
  }

  toast.innerHTML = `
    <div class="toast-icon">${iconSvg}</div>
    <div class="toast-message">${message}</div>
  `;

  toastContainer.appendChild(toast);

  // Auto-dismiss logic
  setTimeout(() => {
    toast.classList.add('dismissing');
    toast.addEventListener('transitionend', () => {
      toast.remove();
    });
  }, 3000);
}

// -------------------------------------------------------------
// CUSTOM CONFIRMATION MODAL
// -------------------------------------------------------------
function showConfirmModal(title, message, confirmCallback) {
  modalTitle.textContent = title;
  modalMessage.textContent = message;
  currentModalCallback = confirmCallback;
  confirmModal.classList.add('active');
}

function hideModal() {
  confirmModal.classList.remove('active');
  currentModalCallback = null;
}

const path = require('path');
const fs = require('fs');
const os = require('os');
const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const { startServer } = require('./server');

const isDev = !app.isPackaged;
let mainWindow = null;
let apiPort = null;

// Startup crashes used to fail silently (console.error is invisible in a packaged
// windowed app — there's no console attached). Any fatal error now writes a log
// file next to the user's data AND shows a message box, so a failure is never
// silent again — this is essential for diagnosing issues on a machine we can't
// remote into.
function reportFatalError(title, err) {
  const message = err && err.stack ? err.stack : String(err);
  try {
    const logDir = app.isReady() ? app.getPath('userData') : os.tmpdir();
    fs.mkdirSync(logDir, { recursive: true });
    const logPath = path.join(logDir, 'medpos-crash.log');
    fs.appendFileSync(logPath, `\n[${new Date().toISOString()}] ${title}\n${message}\n`);
    message.__logPath = logPath; // not used by dialog, just documents where it went
  } catch {
    /* if we can't even write the log, still show the dialog below */
  }
  const logHint = `\n\nA log of this error was saved to:\n${path.join(os.tmpdir(), 'medpos-crash.log')}` +
    (app.isReady() ? ` or\n${path.join(app.getPath('userData'), 'medpos-crash.log')}` : '');
  dialog.showErrorBox(title, `${message}${logHint}`);
}

async function boot() {
  const dataDir = app.getPath('userData');
  // startServer also applies any staged restore and runs the silent daily backup
  const { port } = await startServer({ dataDir, desktopDir: app.getPath('desktop'), port: 0 });
  apiPort = port;
  createWindow();
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    title: 'MedPOS',
    backgroundColor: '#F9FAFB',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });
  mainWindow.setMenuBarVisibility(false);

  mainWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription) => {
    reportFatalError('MedPOS could not load its interface', new Error(`${errorDescription} (code ${errorCode})`));
  });

  if (isDev) {
    mainWindow.loadURL('http://localhost:5173');
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  // External links open in the system browser, never inside the app
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://localhost')) return { action: 'allow' };
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => { mainWindow = null; });
}

ipcMain.handle('medpos:get-api-port', () => apiPort);

app.whenReady().then(boot).catch((err) => {
  reportFatalError('MedPOS failed to start', err);
  app.quit();
});

// Safety net: anything else that slips through (a bad require, a rejected
// promise nobody awaited) would previously crash with no visible trace.
process.on('uncaughtException', (err) => {
  reportFatalError('MedPOS encountered an unexpected error', err);
  app.quit();
});
process.on('unhandledRejection', (err) => {
  reportFatalError('MedPOS encountered an unexpected error', err);
  app.quit();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0 && apiPort) createWindow();
});

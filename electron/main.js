const path = require('path');
const { app, BrowserWindow, ipcMain, shell } = require('electron');
const { startServer } = require('./server');
const { runDailyBackup } = require('./server/helpers/backup');

const isDev = !app.isPackaged;
let mainWindow = null;
let apiPort = null;

async function boot() {
  const dataDir = app.getPath('userData');
  const { port } = await startServer({ dataDir, port: 0 }); // dynamic free port
  apiPort = port;

  // Silent daily backup to <Desktop>/MedPOS_Backup
  runDailyBackup(path.join(dataDir, 'medpos_data.db'), app.getPath('desktop'));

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
  console.error('Fatal startup error:', err);
  app.quit();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0 && apiPort) createWindow();
});

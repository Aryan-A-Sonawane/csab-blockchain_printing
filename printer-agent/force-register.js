const { app } = require('electron');
const path = require('path');

app.whenReady().then(() => {
  const execPath = process.execPath;
  const appPath = path.resolve(__dirname);
  console.log('ExecPath:', execPath);
  console.log('AppPath:', appPath);
  
  const success = app.setAsDefaultProtocolClient('secureprint', execPath, [appPath]);
  console.log('Protocol registration success:', success);
  
  if (!success) {
    console.log('Failed to register protocol. Check Windows permissions or paths.');
  }
  
  app.quit();
});

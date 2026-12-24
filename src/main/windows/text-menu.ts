// Right-click in any text box: Undo, Redo, Cut, Copy, Paste, Delete and Select all, as in Windows. Electron shows no
// menu of its own, so
// right-clicking the location box, Search, tags, notes or a name did nothing. Places that have their own right-click
// menu keep it (they stop this one). Only the clipboard and the text being typed change.
import { Menu, type BrowserWindow } from 'electron';

export function textBoxMenu(win: BrowserWindow): void {
  win.webContents.on('context-menu', (_e, p) => {
    if (!p.isEditable) return;
    const f = p.editFlags;
    Menu.buildFromTemplate([
      { label: 'Undo', role: 'undo', enabled: f.canUndo },
      { label: 'Redo', role: 'redo', enabled: f.canRedo },
      { type: 'separator' },
      { label: 'Cut', role: 'cut', enabled: f.canCut },
      { label: 'Copy', role: 'copy', enabled: f.canCopy },
      { label: 'Paste', role: 'paste', enabled: f.canPaste },
      { label: 'Delete', role: 'delete', enabled: f.canDelete },
      { type: 'separator' },
      { label: 'Select all', role: 'selectAll', enabled: f.canSelectAll },
    ]).popup({ window: win });
  });
}

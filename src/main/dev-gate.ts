// Loaded first: in the installed app the developer check
// switches (VO_CAPTURE, VO_EVAL_FILE, VO_DIALOG_FILE …) do nothing — they are taken away before any part of the app
// reads them, so nobody can make the installed app run outside scripts through them. Development runs keep them.
import { app } from 'electron';

if (app.isPackaged) for (const k of Object.keys(process.env)) if (k.startsWith('VO_')) delete process.env[k];

// VisaiThumbs.dll: File Explorer pictures for videos, sound files, images and PDF files.
// A product by VISAI Studio.
//
// Once Media Edit is installed, every file shows its picture in File Explorer, never
// an app logo: a video its picture, a sound file its waveform, an image the image, a PDF its first page.
//
// For each file Explorer asks a picture for:
//   - Video, image, PDF: Windows' own picture maker for that type is asked first (the one the installer found there,
//     kept in HKLM\Software\VISAI Studio\Media Edit\ExplorerPictures, or the one Windows has for the type's group).
//     Every file Windows can show looks exactly as before.
//   - Only when that gives nothing:
//       video: one frame read with the user's own FFmpeg (never shipped); a video with no picture in it: its waveform;
//       image: the image read with the user's FFmpeg (types Windows cannot read, such as PSD or TGA);
//       PDF:   the first page drawn by Windows' own PDF reader (Windows.Data.Pdf), no FFmpeg needed.
//   - Sound: always the waveform, drawn like Media Edit's gallery tiles. The sound is read with Windows' own decoder
//     (Media Foundation; no FFmpeg needed: MP3, M4A, AAC, WAV, WMA, FLAC and, where Windows has them, OGG and OPUS),
//     AIFF by this file's own reader, anything else with the user's FFmpeg.
//   - Turned off in Media Edit's Settings (HKCU\Software\VISAI Studio\Media Edit, ExplorerPictures = 0): only Windows'
//     own pictures, as before.
// Safeguards: files are only read. FFmpeg runs as its own program (a fault in it cannot stop Explorer), hidden, at low
// priority, given nothing but its output pipe, stopped after 20 seconds (30 for a whole sound). Windows' sound decoder
// and PDF reader are stopped after 30 and 15 seconds. Everything that comes back is checked before use.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <shlobj.h>
#include <shlwapi.h>
#include <thumbcache.h>
#include <wincodec.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mfreadwrite.h>
#include <shcore.h>
#include <cmath>
#include <cstring>
#include <new>
#include <mutex>
#include <string>
#include <vector>
#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Storage.h>
#include <winrt/Windows.Storage.Streams.h>
#include <winrt/Windows.Data.Pdf.h>

#pragma comment(lib, "shlwapi.lib")
#pragma comment(lib, "shell32.lib")
#pragma comment(lib, "ole32.lib")
#pragma comment(lib, "advapi32.lib")
#pragma comment(lib, "gdi32.lib")
#pragma comment(lib, "windowscodecs.lib")
#pragma comment(lib, "mfplat.lib")
#pragma comment(lib, "mfreadwrite.lib")
#pragma comment(lib, "mfuuid.lib")
#pragma comment(lib, "shcore.lib")
#pragma comment(lib, "windowsapp.lib")

// {B06E9EF3-940B-457D-9AB2-7BBCB61C4F39}
static const CLSID CLSID_VisaiThumbs = { 0xb06e9ef3, 0x940b, 0x457d, { 0x9a, 0xb2, 0x7b, 0xbc, 0xb6, 0x1c, 0x4f, 0x39 } };
// Windows' own video picture maker (shell32), asked for a video type when the installer kept nothing for it.
static const CLSID CLSID_WindowsVideo = { 0x9dbd2c50, 0x62ad, 0x11d0, { 0xb8, 0x06, 0x00, 0xc0, 0x4f, 0xd7, 0x06, 0xec } };

static const wchar_t* MACHINE_KEY = L"Software\\VISAI Studio\\Media Edit\\ExplorerPictures";
static const wchar_t* USER_KEY = L"Software\\VISAI Studio\\Media Edit";
static const wchar_t* THUMB_SHELLEX = L"\\ShellEx\\{e357fccd-a995-4576-b01f-234630154e96}";

static long g_objects = 0, g_locks = 0;

#ifdef VISAI_DEBUG
#include <cstdio>
// Developer builds only: a log in LocalLow (the one folder Windows' limited helper process may write to).
static void TRACE(const wchar_t* fmt, ...) {
  wchar_t path[MAX_PATH];
  if (!ExpandEnvironmentStringsW(L"%USERPROFILE%\\AppData\\LocalLow\\visai-thumbs-debug.log", path, MAX_PATH)) return;
  FILE* f = nullptr;
  if (_wfopen_s(&f, path, L"a, ccs=UTF-8") || !f) return;
  fwprintf(f, L"[%lu] ", GetCurrentProcessId());
  va_list a; va_start(a, fmt); vfwprintf(f, fmt, a); va_end(a);
  fclose(f);
}
#else
#define TRACE(...) ((void)0)
#endif

// ---------------------------------------------------------------------------------------------------------------
// Small helpers

static bool isAbsolute(const std::wstring& p) {
  return (p.size() > 3 && p[1] == L':' && (p[2] == L'\\' || p[2] == L'/')) || (p.size() > 2 && p[0] == L'\\' && p[1] == L'\\');
}

static bool fileExists(const std::wstring& p) {
  DWORD a = GetFileAttributesW(p.c_str());
  return a != INVALID_FILE_ATTRIBUTES && !(a & FILE_ATTRIBUTE_DIRECTORY);
}

static std::wstring readString(HKEY root, const std::wstring& key, const wchar_t* name) {
  wchar_t buf[1024]; DWORD size = sizeof(buf);
  if (RegGetValueW(root, key.c_str(), name, RRF_RT_REG_SZ, nullptr, buf, &size) != ERROR_SUCCESS) return L"";
  return buf;
}

static std::wstring lower(std::wstring s) { for (auto& c : s) c = (wchar_t)towlower(c); return s; }

static std::wstring extensionOf(const std::wstring& name) {
  size_t dot = name.find_last_of(L'.'), slash = name.find_last_of(L"\\/");
  if (dot == std::wstring::npos || (slash != std::wstring::npos && dot < slash)) return L"";
  return lower(name.substr(dot));
}

/** Whether Media Edit's own pictures are on (its Settings; on unless turned off). */
static bool picturesOn() {
  DWORD v = 1, size = sizeof(v);
  if (RegGetValueW(HKEY_CURRENT_USER, USER_KEY, L"ExplorerPictures", RRF_RT_REG_DWORD, nullptr, &v, &size) != ERROR_SUCCESS) return true;
  return v != 0;
}

/** The user's FFmpeg: where Media Edit found it, then PATH, then the usual folders (as Media Edit looks). */
static std::wstring findFfmpeg() {
#ifdef VISAI_DEBUG
  if (GetEnvironmentVariableW(L"VISAI_NO_FFMPEG", nullptr, 0)) return L"";   // developer check: a PC without FFmpeg
#endif
  std::wstring saved = readString(HKEY_CURRENT_USER, USER_KEY, L"FFmpeg");
  if (isAbsolute(saved) && fileExists(saved)) return saved;
  wchar_t found[MAX_PATH];
  if (SearchPathW(nullptr, L"ffmpeg.exe", nullptr, MAX_PATH, found, nullptr)) return found;
  std::vector<std::wstring> folders = { L"C:\\ffmpeg\\bin", L"C:\\Program Files\\ffmpeg\\bin", L"C:\\ProgramData\\chocolatey\\bin" };
  PWSTR known = nullptr;
  if (SUCCEEDED(SHGetKnownFolderPath(FOLDERID_Profile, 0, nullptr, &known))) folders.push_back(std::wstring(known) + L"\\scoop\\shims");
  CoTaskMemFree(known); known = nullptr;
  if (SUCCEEDED(SHGetKnownFolderPath(FOLDERID_LocalAppData, 0, nullptr, &known))) folders.push_back(std::wstring(known) + L"\\Microsoft\\WinGet\\Links");
  CoTaskMemFree(known);
  for (auto& f : folders) { std::wstring p = f + L"\\ffmpeg.exe"; if (fileExists(p)) return p; }
  return L"";
}

// ---------------------------------------------------------------------------------------------------------------
// What kind of file

enum class Kind { Video, Sound, Image, Pdf };

// The installer registers these; anything else it registers is a video type.
static const wchar_t* const SOUND_TYPES[] = { L".mp3", L".wav", L".m4a", L".aac", L".flac", L".ogg", L".opus", L".wma", L".aif", L".aiff" };
static const wchar_t* const IMAGE_TYPES[] = { L".heic", L".heif", L".avif", L".webp", L".psd", L".tga", L".exr", L".dds", L".jxl", L".jp2", L".hdr", L".dpx" };

static Kind kindOf(const std::wstring& ext) {
  for (auto t : SOUND_TYPES) if (ext == t) return Kind::Sound;
  for (auto t : IMAGE_TYPES) if (ext == t) return Kind::Image;
  if (ext == L".pdf") return Kind::Pdf;
  return Kind::Video;
}

// ---------------------------------------------------------------------------------------------------------------
// Windows' own picture maker

static bool handlerAt(const std::wstring& key, CLSID& out) {
  std::wstring v = readString(HKEY_LOCAL_MACHINE, key + THUMB_SHELLEX, nullptr);
  return !v.empty() && SUCCEEDED(CLSIDFromString(v.c_str(), &out)) && !IsEqualCLSID(out, CLSID_VisaiThumbs);
}

/** The picture maker Windows had for the type: kept by the installer, else the type's or its group's own. */
static bool windowsHandler(const std::wstring& ext, Kind kind, CLSID& clsid) {
  wchar_t buf[64]; DWORD size = sizeof(buf);
  LSTATUS kept = RegGetValueW(HKEY_LOCAL_MACHINE, MACHINE_KEY, ext.c_str(), RRF_RT_REG_SZ, nullptr, buf, &size);
  if (kept == ERROR_SUCCESS && buf[0] && SUCCEEDED(CLSIDFromString(buf, &clsid)) && !IsEqualCLSID(clsid, CLSID_VisaiThumbs)) return true;
  if (handlerAt(L"Software\\Classes\\SystemFileAssociations\\" + ext, clsid)) return true;
  std::wstring group = lower(readString(HKEY_LOCAL_MACHINE, L"Software\\Classes\\" + ext, L"PerceivedType"));
  if (!group.empty() && handlerAt(L"Software\\Classes\\SystemFileAssociations\\" + group, clsid)) return true;
  if (kept != ERROR_SUCCESS && kind == Kind::Video) { clsid = CLSID_WindowsVideo; return true; }
  return false;
}

static HRESULT askWindows(const std::wstring& ext, Kind kind, const std::wstring& path, UINT cx, HBITMAP* bmp, WTS_ALPHATYPE* alpha) {
  CLSID clsid;
  if (!windowsHandler(ext, kind, clsid)) return E_FAIL;
  IThumbnailProvider* tp = nullptr;
  HRESULT hr = CoCreateInstance(clsid, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&tp));
  if (FAILED(hr)) return hr;
  hr = E_NOINTERFACE;
  IInitializeWithStream* ws = nullptr;
  IInitializeWithItem* wi = nullptr;
  IInitializeWithFile* wf = nullptr;
  if (SUCCEEDED(tp->QueryInterface(IID_PPV_ARGS(&wi)))) {
    IShellItem* item = nullptr;
    hr = SHCreateItemFromParsingName(path.c_str(), nullptr, IID_PPV_ARGS(&item));
    if (SUCCEEDED(hr)) { hr = wi->Initialize(item, STGM_READ); item->Release(); }
    wi->Release();
  } else if (SUCCEEDED(tp->QueryInterface(IID_PPV_ARGS(&wf)))) {
    hr = wf->Initialize(path.c_str(), STGM_READ);
    wf->Release();
  } else if (SUCCEEDED(tp->QueryInterface(IID_PPV_ARGS(&ws)))) {
    // A picture maker that reads the file itself: it gets the file, read-only.
    IStream* st = nullptr;
    hr = SHCreateStreamOnFileEx(path.c_str(), STGM_READ | STGM_SHARE_DENY_NONE, 0, FALSE, nullptr, &st);
    if (SUCCEEDED(hr)) { hr = ws->Initialize(st, STGM_READ); st->Release(); }
    ws->Release();
  }
  if (SUCCEEDED(hr)) hr = tp->GetThumbnail(cx, bmp, alpha);
  tp->Release();
  TRACE(L"windows: 0x%08x\n", hr);
  if (SUCCEEDED(hr) && !*bmp) hr = E_FAIL;
  return hr;
}

// ---------------------------------------------------------------------------------------------------------------
// FFmpeg

static const DWORD MAX_OUTPUT = 64u << 20;   // a picture this program asks for is far smaller

/** Where output goes, piece by piece; false: stop (too much). */
struct Sink { virtual bool take(const BYTE* data, DWORD n) = 0; };

/** Collects one picture file. */
struct BytesSink : Sink {
  std::vector<BYTE> out;
  bool take(const BYTE* data, DWORD n) override {
    if (out.size() + n > MAX_OUTPUT) return false;
    out.insert(out.end(), data, data + n);
    return true;
  }
};

/** The loudest sample of each 32 ms part of a sound (16-bit, any number of channels), small however long the sound is. */
struct PeakSink : Sink {
  std::vector<unsigned short> parts;
  DWORD channels = 1, part = 256, ch = 0, inPart = 0;
  int loudest = 0;
  BYTE carry = 0;
  bool haveCarry = false;
  void format(DWORD chans, DWORD rate) {
    channels = chans ? chans : 1;
    part = rate / 31 ? rate / 31 : 1;
  }
  void sample(int v) {
    if (v < 0) v = -v;
    if (v > 32767) v = 32767;
    if (v > loudest) loudest = v;
    if (++ch < channels) return;
    ch = 0;
    if (++inPart == part) { parts.push_back((unsigned short)loudest); loudest = 0; inPart = 0; }
  }
  bool take(const BYTE* data, DWORD n) override {
    DWORD i = 0;
    if (haveCarry && n) { sample((short)(carry | (data[0] << 8))); haveCarry = false; i = 1; }
    for (; i + 1 < n; i += 2) sample((short)(data[i] | (data[i + 1] << 8)));
    if (i < n) { carry = data[i]; haveCarry = true; }
    return parts.size() < (64u << 20) / sizeof(unsigned short);
  }
  void finish() { if (inPart) { parts.push_back((unsigned short)loudest); loudest = 0; inPart = 0; } }
};

static bool runFfmpeg(const std::wstring& exe, const std::wstring& args, DWORD waitMs, Sink& sink) {
  std::wstring cmd = L"\"" + exe + L"\" " + args;
  SECURITY_ATTRIBUTES sa = { sizeof(sa), nullptr, TRUE };
  HANDLE rd = nullptr, wr = nullptr;
  if (!CreatePipe(&rd, &wr, &sa, 1 << 20)) return false;
  SetHandleInformation(rd, HANDLE_FLAG_INHERIT, 0);
  HANDLE nul = CreateFileW(L"NUL", GENERIC_READ | GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE, &sa, OPEN_EXISTING, 0, nullptr);
  if (nul == INVALID_HANDLE_VALUE) { CloseHandle(rd); CloseHandle(wr); return false; }

  // Only the output pipe and NUL are handed to FFmpeg, nothing else this process holds.
  SIZE_T attrSize = 0;
  InitializeProcThreadAttributeList(nullptr, 1, 0, &attrSize);
  std::vector<BYTE> attrBuf(attrSize);
  auto attrs = reinterpret_cast<LPPROC_THREAD_ATTRIBUTE_LIST>(attrBuf.data());
  HANDLE inherit[2] = { wr, nul };
  bool ok = InitializeProcThreadAttributeList(attrs, 1, 0, &attrSize) &&
    UpdateProcThreadAttribute(attrs, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST, inherit, sizeof(inherit), nullptr, nullptr);

  STARTUPINFOEXW si = {};
  si.StartupInfo.cb = sizeof(si);
  si.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
  si.StartupInfo.hStdInput = nul;
  si.StartupInfo.hStdOutput = wr;
  si.StartupInfo.hStdError = nul;
  si.lpAttributeList = attrs;
  PROCESS_INFORMATION pi = {};
  HANDLE job = CreateJobObjectW(nullptr, nullptr);
  if (job) {
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION li = {};
    li.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    SetInformationJobObject(job, JobObjectExtendedLimitInformation, &li, sizeof(li));
  }
  std::vector<wchar_t> line(cmd.begin(), cmd.end());
  line.push_back(0);
  ok = ok && CreateProcessW(exe.c_str(), line.data(), nullptr, nullptr, TRUE,
    CREATE_NO_WINDOW | CREATE_SUSPENDED | BELOW_NORMAL_PRIORITY_CLASS | EXTENDED_STARTUPINFO_PRESENT, nullptr, nullptr, &si.StartupInfo, &pi);
  DeleteProcThreadAttributeList(attrs);
  CloseHandle(wr);
  CloseHandle(nul);
  if (!ok) { CloseHandle(rd); if (job) CloseHandle(job); return false; }
  if (job) AssignProcessToJobObject(job, pi.hProcess);
  ResumeThread(pi.hThread);
  CloseHandle(pi.hThread);

  // Read while FFmpeg works (its pipe would fill otherwise); stopped when the time is up or there is too much output.
  ULONGLONG until = GetTickCount64() + waitMs;
  bool tooMuch = false, gotAny = false;
  std::vector<BYTE> buf(1 << 16);
  for (;;) {
    DWORD avail = 0;
    if (!PeekNamedPipe(rd, nullptr, 0, nullptr, &avail, nullptr)) break;   // FFmpeg closed its end: finished
    if (avail) {
      DWORD got = 0;
      if (!ReadFile(rd, buf.data(), avail < buf.size() ? avail : (DWORD)buf.size(), &got, nullptr)) break;
      if (got) gotAny = true;
      if (!sink.take(buf.data(), got)) { tooMuch = true; break; }
      if (GetTickCount64() > until) { tooMuch = true; break; }
      continue;
    }
    if (GetTickCount64() > until) { tooMuch = true; break; }
    WaitForSingleObject(pi.hProcess, 10);
  }
  if (tooMuch) TerminateProcess(pi.hProcess, 1);
  WaitForSingleObject(pi.hProcess, 2000);
  DWORD code = 1;
  GetExitCodeProcess(pi.hProcess, &code);
  CloseHandle(pi.hProcess);
  CloseHandle(rd);
  if (job) CloseHandle(job);
  return !tooMuch && code == 0 && gotAny;
}

/** An empty top-down 32-bit picture to draw into. */
static HBITMAP newPicture(LONG w, LONG hgt, DWORD** px) {
  BITMAPINFO bi = {};
  bi.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
  bi.bmiHeader.biWidth = w;
  bi.bmiHeader.biHeight = -hgt;   // top row first
  bi.bmiHeader.biPlanes = 1;
  bi.bmiHeader.biBitCount = 32;
  bi.bmiHeader.biCompression = BI_RGB;
  void* bits = nullptr;
  HBITMAP bmp = CreateDIBSection(nullptr, &bi, DIB_RGB_COLORS, &bits, nullptr, 0);
  if (!bmp || !bits) { if (bmp) DeleteObject(bmp); return nullptr; }
  *px = static_cast<DWORD*>(bits);
  return bmp;
}

/** The picture FFmpeg sent (a plain 24-bit BMP), checked, as a picture Explorer can use. */
static HBITMAP fromBmp(const std::vector<BYTE>& b) {
  if (b.size() < 54 || b[0] != 'B' || b[1] != 'M') return nullptr;
  DWORD off = *reinterpret_cast<const DWORD*>(&b[10]);
  const BITMAPINFOHEADER* h = reinterpret_cast<const BITMAPINFOHEADER*>(&b[14]);
  if (h->biSize < 40 || h->biBitCount != 24 || h->biCompression != BI_RGB || h->biPlanes != 1) return nullptr;
  LONG w = h->biWidth, hh = h->biHeight;
  bool bottomUp = hh > 0;
  if (hh < 0) hh = -hh;
  if (w <= 0 || hh <= 0 || w > 8192 || hh > 8192) return nullptr;
  size_t row = ((size_t)w * 3 + 3) & ~(size_t)3;
  if (off < 54 || off > b.size() || row * (size_t)hh > b.size() - off) return nullptr;
  DWORD* px = nullptr;
  HBITMAP bmp = newPicture(w, hh, &px);
  if (!bmp) return nullptr;
  BYTE* dst = reinterpret_cast<BYTE*>(px);
  for (LONG y = 0; y < hh; y++) {
    const BYTE* src = &b[off + row * (size_t)(bottomUp ? hh - 1 - y : y)];
    BYTE* d = dst + (size_t)y * w * 4;
    for (LONG x = 0; x < w; x++) { d[0] = src[0]; d[1] = src[1]; d[2] = src[2]; d[3] = 255; d += 4; src += 3; }
  }
  return bmp;
}

/** A .ts file can be a video stream or program code: a video stream starts with a sync byte (0x47) every 188 bytes. */
static bool looksLikeVideoStream(const std::wstring& path) {
  HANDLE f = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr, OPEN_EXISTING, 0, nullptr);
  if (f == INVALID_HANDLE_VALUE) return false;
  BYTE b[189] = {};
  DWORD got = 0;
  bool ok = ReadFile(f, b, sizeof(b), &got, nullptr) && got == sizeof(b) && b[0] == 0x47 && b[188] == 0x47;
  CloseHandle(f);
  return ok;
}

/** One picture with FFmpeg: a frame of a video (`at` seconds in) or an image (`at` empty). */
static HBITMAP ffmpegPicture(const std::wstring& exe, const std::wstring& path, UINT cx, const wchar_t* at) {
  if (cx < 16) cx = 16;
  if (cx > 2048) cx = 2048;
  std::wstring size = std::to_wstring(cx);
  BytesSink out;
  std::wstring seek = at && *at ? std::wstring(L"-ss ") + at + L" " : L"";
  if (!runFfmpeg(exe, L"-hide_banner -nostdin -v error -threads 2 " + seek + L"-i \"file:" + path +
      L"\" -map 0:v:0 -frames:v 1 -vf \"scale=" + size + L":" + size + L":force_original_aspect_ratio=decrease\" -an -sn -dn"
      L" -pix_fmt bgr24 -c:v bmp -f image2pipe pipe:1", 20000, out)) return nullptr;
  TRACE(L"bytes=%zu\n", out.out.size());
  return fromBmp(out.out);
}

// ---------------------------------------------------------------------------------------------------------------
// Sound: the waveform

// Media Edit's gallery tile: the tile's dark colour and the waveform's green (audio-wave-thumb.ts, #3FB950).
static const BYTE BG_R = 0x1B, BG_G = 0x1E, BG_B = 0x23;
static const BYTE WAVE_R = 0x3F, WAVE_G = 0xB9, WAVE_B = 0x50;

/** Green bars mirrored around the middle line, as the gallery draws them, in the 16:9 shape of a video picture. */
static HBITMAP drawWave(const std::vector<unsigned short>& parts, UINT cx) {
  LONG w = (LONG)(cx < 64 ? 64 : cx > 1024 ? 1024 : cx), hgt = w * 9 / 16;
  DWORD* px = nullptr;
  HBITMAP bmp = newPicture(w, hgt, &px);
  if (!bmp) return nullptr;
  const DWORD bg = 0xFF000000u | (BG_R << 16) | (BG_G << 8) | BG_B, green = 0xFF000000u | (WAVE_R << 16) | (WAVE_G << 8) | WAVE_B;
  for (LONG i = 0; i < w * hgt; i++) px[i] = bg;

  // The drawing area as in a gallery tile (6% in at the sides, 10% at top and bottom); bars about 4 pixels apart.
  double left = w * 0.06, right = w * 0.94, top = hgt * 0.10, bottom = hgt * 0.90;
  double mid = (top + bottom) / 2, room = (bottom - top) * 0.42;
  int bars = (int)((right - left) / 4);
  if (bars < 8) bars = 8;
  unsigned short loudest = 1;
  for (auto v : parts) if (v > loudest) loudest = v;
  double pitch = (right - left) / bars, barW = pitch * 0.62 < 1 ? 1 : pitch * 0.62;
  size_t n = parts.size();
  for (int b = 0; b < bars; b++) {
    size_t from = n * (size_t)b / (size_t)bars, to = n * (size_t)(b + 1) / (size_t)bars;
    if (to <= from) to = from + 1;
    unsigned short peak = 0;
    for (size_t i = from; i < to && i < n; i++) if (parts[i] > peak) peak = parts[i];
    double half = (double)peak / loudest * room;
    if (half < 0.75) half = 0.75;
    LONG x0 = (LONG)(left + b * pitch + (pitch - barW) / 2 + 0.5), x1 = (LONG)(left + b * pitch + (pitch + barW) / 2 + 0.5);
    LONG y0 = (LONG)(mid - half + 0.5), y1 = (LONG)(mid + half + 0.5);
    if (x1 <= x0) x1 = x0 + 1;
    if (y1 <= y0) y1 = y0 + 1;
    for (LONG y = y0 < 0 ? 0 : y0; y < y1 && y < hgt; y++)
      for (LONG x = x0 < 0 ? 0 : x0; x < x1 && x < w; x++) px[y * w + x] = green;
  }
  return bmp;
}

/** The sound read with Windows' own decoder (Media Foundation), as 16-bit samples. No FFmpeg needed. */
static bool soundWithWindows(const std::wstring& path, PeakSink& sink) {
  if (FAILED(MFStartup(MF_VERSION, MFSTARTUP_LITE))) return false;
  bool ok = false;
  IMFSourceReader* reader = nullptr;
  IMFMediaType* want = nullptr;
  IMFMediaType* got = nullptr;
  const DWORD AUDIO = (DWORD)MF_SOURCE_READER_FIRST_AUDIO_STREAM;
  if (SUCCEEDED(MFCreateSourceReaderFromURL(path.c_str(), nullptr, &reader)) &&
      SUCCEEDED(reader->SetStreamSelection((DWORD)MF_SOURCE_READER_ALL_STREAMS, FALSE)) &&
      SUCCEEDED(reader->SetStreamSelection(AUDIO, TRUE)) &&
      SUCCEEDED(MFCreateMediaType(&want)) &&
      SUCCEEDED(want->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Audio)) &&
      SUCCEEDED(want->SetGUID(MF_MT_SUBTYPE, MFAudioFormat_PCM)) &&
      SUCCEEDED(want->SetUINT32(MF_MT_AUDIO_BITS_PER_SAMPLE, 16)) &&
      SUCCEEDED(reader->SetCurrentMediaType(AUDIO, nullptr, want)) &&
      SUCCEEDED(reader->GetCurrentMediaType(AUDIO, &got))) {
    UINT32 chans = MFGetAttributeUINT32(got, MF_MT_AUDIO_NUM_CHANNELS, 0);
    UINT32 rate = MFGetAttributeUINT32(got, MF_MT_AUDIO_SAMPLES_PER_SECOND, 0);
    UINT32 bits = MFGetAttributeUINT32(got, MF_MT_AUDIO_BITS_PER_SAMPLE, 0);
    if (chans && chans <= 64 && rate && bits == 16) {
      sink.format(chans, rate);
      ULONGLONG until = GetTickCount64() + 30000;
      for (;;) {
        DWORD flags = 0;
        IMFSample* s = nullptr;
        if (FAILED(reader->ReadSample(AUDIO, 0, nullptr, &flags, nullptr, &s))) break;
        bool full = false;
        if (s) {
          IMFMediaBuffer* b = nullptr;
          if (SUCCEEDED(s->ConvertToContiguousBuffer(&b))) {
            BYTE* p = nullptr;
            DWORD len = 0;
            if (SUCCEEDED(b->Lock(&p, nullptr, &len))) { full = !sink.take(p, len); b->Unlock(); }
            b->Release();
          }
          s->Release();
        }
        if (full || (flags & MF_SOURCE_READERF_ERROR) || GetTickCount64() > until) break;
        if (flags & MF_SOURCE_READERF_ENDOFSTREAM) { ok = true; break; }
      }
    }
  }
  if (got) got->Release();
  if (want) want->Release();
  if (reader) reader->Release();
  MFShutdown();
  sink.finish();
  TRACE(L"windows sound: %d parts=%zu\n", ok, sink.parts.size());
  return ok && !sink.parts.empty();
}

static DWORD be32(const BYTE* p) { return ((DWORD)p[0] << 24) | ((DWORD)p[1] << 16) | ((DWORD)p[2] << 8) | p[3]; }
static WORD be16(const BYTE* p) { return (WORD)((p[0] << 8) | p[1]); }

/** AIFF / AIFC (plain samples), which Windows' decoder does not read: this file's own reader. */
static bool soundFromAiff(const std::wstring& path, PeakSink& sink) {
  HANDLE f = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr, OPEN_EXISTING, FILE_FLAG_SEQUENTIAL_SCAN, nullptr);
  if (f == INVALID_HANDLE_VALUE) return false;
  auto readAt = [&](LONGLONG at, BYTE* buf, DWORD n) {
    LARGE_INTEGER li; li.QuadPart = at;
    DWORD got = 0;
    return SetFilePointerEx(f, li, nullptr, FILE_BEGIN) && ReadFile(f, buf, n, &got, nullptr) && got == n;
  };
  bool ok = false;
  BYTE head[12];
  if (readAt(0, head, 12) && !memcmp(head, "FORM", 4) && (!memcmp(head + 8, "AIFF", 4) || !memcmp(head + 8, "AIFC", 4))) {
    bool aifc = !memcmp(head + 8, "AIFC", 4), little = false, plain = true;
    WORD chans = 0, bits = 0;
    double rate = 0;
    LONGLONG data = -1, dataLen = 0, at = 12, end = 8 + (LONGLONG)be32(head + 4);
    LARGE_INTEGER size;
    if (GetFileSizeEx(f, &size) && end > size.QuadPart) end = size.QuadPart;
    for (int guard = 0; at + 8 <= end && guard < 4096; guard++) {
      BYTE ch[8];
      if (!readAt(at, ch, 8)) break;
      LONGLONG len = be32(ch + 4);
      if (!memcmp(ch, "COMM", 4) && len >= 18) {
        BYTE c[26] = {};
        if (!readAt(at + 8, c, len >= 22 ? 22 : 18)) break;
        chans = be16(c); bits = be16(c + 6);
        // The sample rate is an 80-bit number: sign and exponent, then a 64-bit mantissa.
        int exp = (be16(c + 8) & 0x7FFF) - 16383 - 63;
        unsigned long long man = ((unsigned long long)be32(c + 10) << 32) | be32(c + 14);
        rate = ldexp((double)man, exp);
        if (aifc && len >= 22) { little = !memcmp(c + 18, "sowt", 4); plain = little || !memcmp(c + 18, "NONE", 4) || !memcmp(c + 18, "twos", 4); }
      } else if (!memcmp(ch, "SSND", 4) && len >= 8) {
        BYTE o[4];
        if (!readAt(at + 8, o, 4)) break;
        data = at + 16 + be32(o);
        dataLen = len - 8 - be32(o);
      }
      at += 8 + len + (len & 1);
    }
    DWORD bytes = (bits + 7) / 8;
    if (plain && chans && chans <= 64 && rate >= 1 && rate < 1e6 && bytes >= 1 && bytes <= 4 && data > 0 && dataLen > 0) {
      sink.format(chans, (DWORD)rate);
      std::vector<BYTE> buf((1 << 16) - (1 << 16) % (bytes * chans));
      LONGLONG done = 0;
      ULONGLONG until = GetTickCount64() + 30000;
      ok = true;
      while (done < dataLen && GetTickCount64() < until) {
        DWORD n = (DWORD)(dataLen - done < (LONGLONG)buf.size() ? dataLen - done : buf.size());
        n -= n % bytes;
        if (!n || !readAt(data + done, buf.data(), n)) break;
        for (DWORD i = 0; i + bytes <= n; i += bytes) {
          const BYTE* s = &buf[i];
          int hi = little ? s[bytes - 1] : s[0];
          int lo = bytes == 1 ? 0 : little ? s[bytes - 2] : s[1];
          // The top 16 bits of each sample (8-bit AIFF samples are signed too).
          sink.sample((short)((hi << 8) | lo));
        }
        done += n;
      }
      sink.finish();
    }
  }
  CloseHandle(f);
  TRACE(L"aiff: %d parts=%zu\n", ok, sink.parts.size());
  return ok && !sink.parts.empty();
}

static bool soundWithFfmpeg(const std::wstring& exe, const std::wstring& path, PeakSink& sink) {
  // The first sound track, one channel, 8000 samples a second: enough for a picture, quick to read.
  sink.format(1, 8000);
  if (!runFfmpeg(exe, L"-hide_banner -nostdin -v error -threads 2 -i \"file:" + path +
      L"\" -map 0:a:0 -vn -sn -dn -ac 1 -ar 8000 -c:a pcm_s16le -f s16le pipe:1", 30000, sink)) return false;
  sink.finish();
  TRACE(L"ffmpeg sound parts=%zu\n", sink.parts.size());
  return !sink.parts.empty();
}

static HRESULT askWave(const std::wstring& path, UINT cx, HBITMAP* bmp, WTS_ALPHATYPE* alpha) {
  std::wstring ext = extensionOf(path);
  PeakSink sink;
  bool ok = (ext == L".aif" || ext == L".aiff") ? soundFromAiff(path, sink) : soundWithWindows(path, sink);
  if (!ok) {
    std::wstring exe = findFfmpeg();
    PeakSink again;
    if (exe.empty() || !soundWithFfmpeg(exe, path, again)) return E_FAIL;
    sink.parts.swap(again.parts);
  }
  HBITMAP b = drawWave(sink.parts, cx);
  if (!b) return E_FAIL;
  *bmp = b;
  *alpha = WTSAT_RGB;
  return S_OK;
}

// ---------------------------------------------------------------------------------------------------------------
// PDF: the first page, drawn by Windows' own PDF reader

/** A picture file in memory (here the PNG of the page) decoded by Windows (WIC) into a picture Explorer can use. */
static HBITMAP fromImageBytes(const std::vector<BYTE>& bytes) {
  if (bytes.empty() || bytes.size() > MAX_OUTPUT) return nullptr;
  HBITMAP result = nullptr;
  IStream* st = SHCreateMemStream(bytes.data(), (UINT)bytes.size());
  IWICImagingFactory* wic = nullptr;
  IWICBitmapDecoder* dec = nullptr;
  IWICBitmapFrameDecode* frame = nullptr;
  IWICFormatConverter* conv = nullptr;
  UINT w = 0, h = 0;
  if (st && SUCCEEDED(CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&wic))) &&
      SUCCEEDED(wic->CreateDecoderFromStream(st, nullptr, WICDecodeMetadataCacheOnDemand, &dec)) &&
      SUCCEEDED(dec->GetFrame(0, &frame)) && SUCCEEDED(frame->GetSize(&w, &h)) && w && h && w <= 8192 && h <= 8192 &&
      SUCCEEDED(wic->CreateFormatConverter(&conv)) &&
      SUCCEEDED(conv->Initialize(frame, GUID_WICPixelFormat32bppBGRA, WICBitmapDitherTypeNone, nullptr, 0, WICBitmapPaletteTypeCustom))) {
    DWORD* px = nullptr;
    HBITMAP bmp = newPicture((LONG)w, (LONG)h, &px);
    if (bmp && SUCCEEDED(conv->CopyPixels(nullptr, w * 4, w * h * 4, reinterpret_cast<BYTE*>(px)))) {
      // Over white (a page), so nothing is see-through.
      for (UINT i = 0; i < w * h; i++) {
        DWORD c = px[i], a = c >> 24;
        if (a == 255) continue;
        DWORD r = ((c >> 16) & 255) * a / 255 + (255 - a), g = ((c >> 8) & 255) * a / 255 + (255 - a), b = (c & 255) * a / 255 + (255 - a);
        px[i] = 0xFF000000u | (r << 16) | (g << 8) | b;
      }
      result = bmp;
    } else if (bmp) DeleteObject(bmp);
  }
  if (conv) conv->Release();
  if (frame) frame->Release();
  if (dec) dec->Release();
  if (wic) wic->Release();
  if (st) st->Release();
  return result;
}

struct PdfJob {
  std::wstring path;
  UINT size = 256;
  std::vector<BYTE> png;
  std::mutex lock;
  winrt::Windows::Foundation::IAsyncInfo current{ nullptr };
  bool stop = false;
};

static DWORD WINAPI pdfWork(void* arg) {
  using namespace winrt::Windows::Data::Pdf;
  using namespace winrt::Windows::Storage;
  using namespace winrt::Windows::Storage::Streams;
  auto* job = static_cast<PdfJob*>(arg);
  winrt::init_apartment(winrt::apartment_type::multi_threaded);
  try {
    auto track = [job](auto op) {
      std::lock_guard<std::mutex> g(job->lock);
      if (job->stop) throw winrt::hresult_canceled();
      job->current = op;
      return op;
    };
    StorageFile file = track(StorageFile::GetFileFromPathAsync(job->path)).get();
    PdfDocument doc = track(PdfDocument::LoadFromFileAsync(file)).get();   // a password-protected PDF: no picture
    if (doc.PageCount() > 0) {
      PdfPage page = doc.GetPage(0);
      auto size = page.Size();
      PdfPageRenderOptions opt;
      if (size.Width >= size.Height) opt.DestinationWidth(job->size); else opt.DestinationHeight(job->size);
      InMemoryRandomAccessStream out;
      track(page.RenderToStreamAsync(out, opt)).get();
      auto n = (uint32_t)out.Size();
      if (n && n <= MAX_OUTPUT) {
        DataReader reader(out.GetInputStreamAt(0));
        track(reader.LoadAsync(n)).get();
        job->png.resize(n);
        reader.ReadBytes(job->png);
      }
    }
  } catch (...) {
    job->png.clear();
  }
  {
    std::lock_guard<std::mutex> g(job->lock);
    job->current = nullptr;
  }
  winrt::uninit_apartment();
  return 0;
}

static HRESULT askPdf(const std::wstring& path, UINT cx, HBITMAP* bmp, WTS_ALPHATYPE* alpha) {
  PdfJob job;
  job.path = path;
  job.size = cx < 32 ? 32 : cx > 1600 ? 1600 : cx;
  // Its own thread (Windows' PDF reader works that way); stopped after 15 seconds, and always waited for.
  HANDLE t = CreateThread(nullptr, 0, pdfWork, &job, 0, nullptr);
  if (!t) return E_FAIL;
  if (WaitForSingleObject(t, 15000) != WAIT_OBJECT_0) {
    {
      std::lock_guard<std::mutex> g(job.lock);
      job.stop = true;
      if (job.current) { try { job.current.Cancel(); } catch (...) {} }
    }
    WaitForSingleObject(t, INFINITE);
    job.png.clear();
  }
  CloseHandle(t);
  TRACE(L"pdf bytes=%zu\n", job.png.size());
  HBITMAP b = fromImageBytes(job.png);
  if (!b) return E_FAIL;
  *bmp = b;
  *alpha = WTSAT_RGB;
  return S_OK;
}

// ---------------------------------------------------------------------------------------------------------------
// Video and image with FFmpeg

static HRESULT askVideo(const std::wstring& path, UINT cx, HBITMAP* bmp, WTS_ALPHATYPE* alpha) {
  std::wstring ext = extensionOf(path);
  if ((ext == L".ts" || ext == L".m2t") && !looksLikeVideoStream(path)) return E_FAIL;
  std::wstring exe = findFfmpeg();
  TRACE(L"ffmpeg=%ls\n", exe.c_str());
  if (exe.empty()) return E_FAIL;   // a video Windows cannot read needs FFmpeg for its picture
  // One second in (past a dark first frame); a very short video: its first frame.
  HBITMAP b = ffmpegPicture(exe, path, cx, L"1");
  if (!b) b = ffmpegPicture(exe, path, cx, L"0");
  if (b) { *bmp = b; *alpha = WTSAT_RGB; return S_OK; }
  // No picture in it (a video file with sound only): its waveform.
  return askWave(path, cx, bmp, alpha);
}

static HRESULT askImage(const std::wstring& path, UINT cx, HBITMAP* bmp, WTS_ALPHATYPE* alpha) {
  std::wstring exe = findFfmpeg();
  if (exe.empty()) return E_FAIL;
  HBITMAP b = ffmpegPicture(exe, path, cx, nullptr);
  if (!b) return E_FAIL;
  *bmp = b;
  *alpha = WTSAT_RGB;
  return S_OK;
}

// ---------------------------------------------------------------------------------------------------------------
// The picture maker Explorer talks to

// Windows hands the file over as a file (its full path), which FFmpeg and Windows' readers need: so this picture maker
// is registered to run where it is asked (DisableProcessIsolation), as Windows' own video picture maker does.
class Provider : public IInitializeWithItem, public IInitializeWithFile, public IThumbnailProvider {
  long refs = 1;
  std::wstring file;
public:
  Provider() { InterlockedIncrement(&g_objects); }
  ~Provider() { InterlockedDecrement(&g_objects); }

  IFACEMETHODIMP QueryInterface(REFIID riid, void** ppv) override {
    if (!ppv) return E_POINTER;
    if (riid == IID_IUnknown || riid == IID_IInitializeWithItem) *ppv = static_cast<IInitializeWithItem*>(this);
    else if (riid == IID_IInitializeWithFile) *ppv = static_cast<IInitializeWithFile*>(this);
    else if (riid == IID_IThumbnailProvider) *ppv = static_cast<IThumbnailProvider*>(this);
    else { *ppv = nullptr; return E_NOINTERFACE; }
    AddRef();
    return S_OK;
  }
  IFACEMETHODIMP_(ULONG) AddRef() override { return InterlockedIncrement(&refs); }
  IFACEMETHODIMP_(ULONG) Release() override { long r = InterlockedDecrement(&refs); if (!r) delete this; return r; }

  IFACEMETHODIMP Initialize(IShellItem* item, DWORD) override {
    if (!file.empty()) return HRESULT_FROM_WIN32(ERROR_ALREADY_INITIALIZED);
    if (!item) return E_INVALIDARG;
    PWSTR p = nullptr;
    HRESULT hr = item->GetDisplayName(SIGDN_FILESYSPATH, &p);
    if (FAILED(hr)) return hr;
    file = p;
    CoTaskMemFree(p);
    TRACE(L"init item %ls\n", file.c_str());
    return S_OK;
  }
  IFACEMETHODIMP Initialize(LPCWSTR path, DWORD) override {
    if (!file.empty()) return HRESULT_FROM_WIN32(ERROR_ALREADY_INITIALIZED);
    if (!path || !*path) return E_INVALIDARG;
    file = path;
    TRACE(L"init file %ls\n", file.c_str());
    return S_OK;
  }

  IFACEMETHODIMP GetThumbnail(UINT cx, HBITMAP* bmp, WTS_ALPHATYPE* alpha) override {
    if (!bmp || !alpha) return E_POINTER;
    *bmp = nullptr;
    *alpha = WTSAT_UNKNOWN;
    if (!isAbsolute(file)) return E_UNEXPECTED;
    std::wstring ext = extensionOf(file);
    Kind kind = kindOf(ext);
    TRACE(L"get %u %ls\n", cx, file.c_str());
    if (kind != Kind::Sound && SUCCEEDED(askWindows(ext, kind, file, cx, bmp, alpha))) return S_OK;
    if (*bmp) { DeleteObject(*bmp); *bmp = nullptr; }
    if (!picturesOn() || file.find(L'"') != std::wstring::npos) return E_FAIL;
    switch (kind) {
      case Kind::Sound: return askWave(file, cx, bmp, alpha);
      case Kind::Pdf: return askPdf(file, cx, bmp, alpha);
      case Kind::Image: return askImage(file, cx, bmp, alpha);
      default: return askVideo(file, cx, bmp, alpha);
    }
  }
};

class Factory : public IClassFactory {
public:
  IFACEMETHODIMP QueryInterface(REFIID riid, void** ppv) override {
    if (!ppv) return E_POINTER;
    if (riid == IID_IUnknown || riid == IID_IClassFactory) { *ppv = static_cast<IClassFactory*>(this); return S_OK; }
    *ppv = nullptr;
    return E_NOINTERFACE;
  }
  IFACEMETHODIMP_(ULONG) AddRef() override { return 2; }
  IFACEMETHODIMP_(ULONG) Release() override { return 1; }
  IFACEMETHODIMP CreateInstance(IUnknown* outer, REFIID riid, void** ppv) override {
    if (!ppv) return E_POINTER;
    *ppv = nullptr;
    if (outer) return CLASS_E_NOAGGREGATION;
    Provider* p = new (std::nothrow) Provider();
    if (!p) return E_OUTOFMEMORY;
    HRESULT hr = p->QueryInterface(riid, ppv);
    p->Release();
    return hr;
  }
  IFACEMETHODIMP LockServer(BOOL lock) override {
    if (lock) InterlockedIncrement(&g_locks); else InterlockedDecrement(&g_locks);
    return S_OK;
  }
};

static Factory g_factory;

BOOL WINAPI DllMain(HINSTANCE dll, DWORD reason, LPVOID) {
  if (reason == DLL_PROCESS_ATTACH) DisableThreadLibraryCalls(dll);
  return TRUE;
}

STDAPI DllGetClassObject(REFCLSID clsid, REFIID riid, void** ppv) {
  if (!ppv) return E_POINTER;
  *ppv = nullptr;
  if (!IsEqualCLSID(clsid, CLSID_VisaiThumbs)) return CLASS_E_CLASSNOTAVAILABLE;
  return g_factory.QueryInterface(riid, ppv);
}

STDAPI DllCanUnloadNow() {
  return (g_objects == 0 && g_locks == 0) ? S_OK : S_FALSE;
}

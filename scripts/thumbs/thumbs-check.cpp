// Developer check for VisaiThumbs.dll: loads it the way Windows does, asks one picture for a video and saves it
// as a BMP. Only reads the video. Usage: thumbs-check.exe <VisaiThumbs.dll> <video> <out.bmp> [size] [file|item|shell]
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shlwapi.h>
#include <shobjidl.h>
#include <thumbcache.h>
#include <cstdio>
#include <cwchar>
#pragma comment(lib, "shlwapi.lib")
#pragma comment(lib, "ole32.lib")
#pragma comment(lib, "gdi32.lib")
#pragma comment(lib, "user32.lib")
#pragma comment(lib, "shell32.lib")

static const CLSID CLSID_VisaiThumbs = { 0xb06e9ef3, 0x940b, 0x457d, { 0x9a, 0xb2, 0x7b, 0xbc, 0xb6, 0x1c, 0x4f, 0x39 } };
typedef HRESULT (STDAPICALLTYPE* GetClassObject)(REFCLSID, REFIID, void**);

static bool save(HBITMAP bmp, const wchar_t* out) {
  BITMAP bm = {};
  GetObjectW(bmp, sizeof(bm), &bm);
  BITMAPINFOHEADER h = { sizeof(h), bm.bmWidth, -bm.bmHeight, 1, 32, BI_RGB };
  DWORD bytes = bm.bmWidth * 4 * bm.bmHeight;
  BYTE* px = new BYTE[bytes];
  HDC dc = GetDC(nullptr);
  GetDIBits(dc, bmp, 0, bm.bmHeight, px, reinterpret_cast<BITMAPINFO*>(&h), DIB_RGB_COLORS);
  ReleaseDC(nullptr, dc);
  BITMAPFILEHEADER f = { 0x4d42, (DWORD)(sizeof(f) + sizeof(h) + bytes), 0, 0, (DWORD)(sizeof(f) + sizeof(h)) };
  FILE* fp = nullptr;
  if (_wfopen_s(&fp, out, L"wb") || !fp) { delete[] px; return false; }
  fwrite(&f, sizeof(f), 1, fp); fwrite(&h, sizeof(h), 1, fp); fwrite(px, bytes, 1, fp);
  fclose(fp);
  delete[] px;
  return true;
}

int wmain(int argc, wchar_t** argv) {
  if (argc < 4) { fwprintf(stderr, L"usage: thumbs-check <dll> <video> <out.bmp> [size]\n"); return 2; }
  UINT cx = argc > 4 ? (UINT)_wtoi(argv[4]) : 256;
  CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
  HMODULE dll = LoadLibraryW(argv[1]);
  if (!dll) { fwprintf(stderr, L"cannot load the dll\n"); return 3; }
  auto get = reinterpret_cast<GetClassObject>(GetProcAddress(dll, "DllGetClassObject"));
  IClassFactory* f = nullptr;
  HRESULT hr = get ? get(CLSID_VisaiThumbs, IID_PPV_ARGS(&f)) : E_FAIL;
  if (FAILED(hr)) { fwprintf(stderr, L"no class: 0x%08x\n", hr); return 4; }
  // [mode]: "file" hands the path over (as Windows does when it gives one), "shell" asks Windows itself, as File
  // Explorer does (the picture maker registered for the type is used), else a shell item.
  bool byFile = argc > 5 && !wcscmp(argv[5], L"file");
  if (argc > 5 && !wcscmp(argv[5], L"shell")) {
    IShellItemImageFactory* sf = nullptr;
    hr = SHCreateItemFromParsingName(argv[2], nullptr, IID_PPV_ARGS(&sf));
    HBITMAP sb = nullptr;
    ULONGLONG s0 = GetTickCount64();
    if (SUCCEEDED(hr)) hr = sf->GetImage({ (LONG)cx, (LONG)cx }, SIIGBF_THUMBNAILONLY, &sb);
    ULONGLONG sms = GetTickCount64() - s0;
    if (FAILED(hr) || !sb) { wprintf(L"FAIL 0x%08x after %llu ms\n", hr, sms); return 1; }
    BITMAP sbm = {};
    GetObjectW(sb, sizeof(sbm), &sbm);
    save(sb, argv[3]);
    wprintf(L"OK %dx%d in %llu ms\n", sbm.bmWidth, sbm.bmHeight, sms);
    return 0;
  }
  IThumbnailProvider* tp = nullptr;
  hr = f->CreateInstance(nullptr, IID_PPV_ARGS(&tp));
  if (SUCCEEDED(hr) && byFile) {
    IInitializeWithFile* init = nullptr;
    hr = tp->QueryInterface(IID_PPV_ARGS(&init));
    if (SUCCEEDED(hr)) { hr = init->Initialize(argv[2], STGM_READ); init->Release(); }
  } else if (SUCCEEDED(hr)) {
    IInitializeWithItem* init = nullptr;
    IShellItem* item = nullptr;
    hr = tp->QueryInterface(IID_PPV_ARGS(&init));
    if (SUCCEEDED(hr)) hr = SHCreateItemFromParsingName(argv[2], nullptr, IID_PPV_ARGS(&item));
    if (SUCCEEDED(hr)) hr = init->Initialize(item, STGM_READ);
  }
  HBITMAP bmp = nullptr; WTS_ALPHATYPE a;
  ULONGLONG t0 = GetTickCount64();
  if (SUCCEEDED(hr)) hr = tp->GetThumbnail(cx, &bmp, &a);
  ULONGLONG ms = GetTickCount64() - t0;
  if (FAILED(hr) || !bmp) { wprintf(L"FAIL 0x%08x after %llu ms\n", hr, ms); return 1; }
  BITMAP bm = {};
  GetObjectW(bmp, sizeof(bm), &bm);
  save(bmp, argv[3]);
  wprintf(L"OK %dx%d in %llu ms\n", bm.bmWidth, bm.bmHeight, ms);
  return 0;
}

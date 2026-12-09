# Dive Studio

Dive Studio helps you bring color back to underwater photos and trim dive videos into clips you can share. You choose a photo or video already on your device. Studio edits it there and saves a separate copy, so you can try different settings and keep your original.

## Open Studio on your phone

**Android offline installer (Android 10 or newer).** Download the APK from the [Android beta release](https://github.com/jtdelosh-ops/Dive-Studio/releases/tag/android-v0.3.1-beta.1). You can download it on an iPhone, save it to **Files** and transfer the file to the Android phone. On Android, open the APK in **Files**, tap **Install**, then **Open**. If prompted, allow that file manager to install this app. Studio works on the first launch without an internet connection. Find saved copies in **Downloads → Dive Studio**. Future APK updates install over the existing copy when signed by the same publisher.

**Web app.** The hosted site is owner-private. Ask James for a link you can access, then follow the instructions for your browser.

- **iPhone.** Open the app link in **Safari**. Tap **Share**. If it is hidden, open the menu beside the address bar and choose **Share**. Scroll down and tap **Add to Home Screen**. Turn on **Open as Web App** if offered, then tap **Add**. If the option is missing, look under **Edit Actions** at the bottom of the share menu. [Apple’s installation guide](https://support.apple.com/en-gb/guide/iphone/iphea86e5236/27/ios/27)
- **Android.** Open the app link in **Chrome**. Tap the **⋮** menu beside the address bar and choose the install option. Depending on your Chrome version, it may be under **Add to Home screen** or **Install and create shortcut**. [Google’s installation guide](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid&hl=en)

**Before you leave Wi-Fi**, open Studio from its new icon and wait for **Offline ready** at the top. Download any photos or videos stored only in iCloud or Google Photos. You can then edit on the boat without uploading footage. To update later, go online and tap **Check for update** at the bottom of Studio.

## Correct your first photo

1. Tap **Photos → Select media** and choose a photo. To practice, download the [sample shark photo](references/shark-input.jpg) to your device first.
2. Leave **Color correction only** and **Auto · per photo** selected. Tap **View original** to compare. If the sand looks too warm or the shark looks too gray, lower the intensity and compare again.
3. Tap **Process batch**, even for one photo. Under **Review & save**, tap **Download copy** to keep the JPEG, or **Share copy** if available. Save the copy before closing Studio.

**Working on several photos?** Select them together. Studio adjusts each one separately. When at least two finished photos are listed, **Download results ZIP** saves them in one download. Open the ZIP in your files app to see the folder of edited photos. To bundle the files you picked before editing, use **Download originals ZIP** after selecting two or more files together.

## Make a video you can share

1. Tap **Video → Select video** and choose your clip. Under **Export range**, keep **Whole video** to use the entire recording or choose **Trim a highlight**.
2. For a highlight, drag the video’s playback bar to the first moment you want to keep. Tap **Set start at playhead**. Move to the last moment and tap **Set end at playhead**.
3. Choose **Touch-up + smaller sharing copy** and tap **Process video**. Keep Studio open until it finishes. Play the result, then tap **Download MP4** or **Share video** if available.

**Unsure about the color?** Pause on a patch of reef or seagrass and tap **Compare 2 seconds**. Switch between **Show original** and **Show corrected** to see how **Reduce blue haze** affects that same moment. **Save sample** keeps the silent comparison. Use **Process video** for the finished clip with its supported audio.

## If something goes wrong

- **Studio can’t open a file.** Try a locally saved JPEG or PNG photo, or a standard-color MP4 or MOV video. If your phone recorded the video in HDR, Studio needs a standard-color (SDR) copy.
- **A long video won’t finish.** Studio has no fixed time limit. Available space and the phone’s video support matter. Try **Trim a highlight** and **Touch-up + smaller sharing copy** first.
- **The result looks off.** Tell James which phone you used, the setting you chose and what changed. For example, “At 0:12 the sand turns pink when I switch to the corrected view.” The [sample photos and comparison notes](references/README.md) show other details to look for.

<details>
<summary><strong>For contributors — run Studio locally and test a change</strong></summary>

This repository contains Studio 0.3.1 with the Reef 1.7 color engine. Use Git and Node.js 24. The app’s browser dependencies are included.

```sh
git clone https://github.com/jtdelosh-ops/Dive-Studio.git
cd Dive-Studio
node --test
node build.mjs
node preview.mjs
```

Open the [local preview](http://127.0.0.1:4173/) in Chrome or Edge and keep the terminal open. After editing the app, rebuild and use **Check for update**. The [reference guide](references/README.md) includes photo comparisons and a three-second synthetic video with audio.

The GitHub workflow runs the unit tests and checks offline JPEG correction and full and trimmed MP4 exports with AAC audio on an Android 15 emulator. It also tests video exports in desktop Chrome. Installation, the phone’s media picker, saving, sharing and long exports still need testing on a physical Android phone. [Android build and test runs](https://github.com/jtdelosh-ops/Dive-Studio/actions/workflows/android-beta.yml)

To host the tested beta, open a successful run and download **dive-studio-android-web** under **Artifacts**. Extract the ZIP and serve its contents over HTTPS, keeping the filenames and folders intact. For a local build, deploy the contents of `dist/`. Serve `sw.js` as JavaScript. The tester link is available once those files are hosted.

| To work on | Start here |
| --- | --- |
| Photo color, video color and shadows | [Color engine](public/engine.js) and [unit tests](test/) |
| Video export, audio and supported formats | [Video engine](public/video-engine.js) and [format checks](public/video-guards.js) |
| Buttons and editing controls | [Page](public/index.html), [photo controls](public/app.js) and [video controls](public/video-ui.js) |
| Offline use and updates | [Build script](build.mjs) and [service worker](service-worker.template.js) |

Video input support covers SDR H.264 or 8-bit HEVC in MP4/MOV containers, up to 4K and 60 fps, with optional AAC audio. The device must support decoding the input and encoding H.264. The bundled video library is Mediabunny 1.66.5. [License](public/mediabunny-license.txt) · [Source and patch details](public/mediabunny-source.txt)

</details>
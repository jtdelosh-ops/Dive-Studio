# Dive Studio

Dive Studio corrects underwater photos and videos on your device. It runs in a desktop browser or as an iPhone Home Screen app. Once the app shows **Offline ready**, you can edit locally downloaded media without an internet connection.

Current build is Studio 0.3.0 with the Reef 1.7 color engine.

## Run it on your computer

You need Git and Node.js. This release was tested with Node.js 24. It includes its browser dependencies, so you can skip `npm install`.

```sh
git clone https://github.com/jtdelosh-ops/Dive-Studio.git
cd Dive-Studio
node --test
node build.mjs
node preview.mjs
```

Open **[the local studio](http://127.0.0.1:4173/)** in Chrome or Edge. The tests should report 33 passes. Keep the preview terminal open while using the app. After editing files in `public/`, rerun `node build.mjs` and tap **Check for update** in the app.

## Try it with the included photos

1. Open **Photos → Select media** and choose [the shark photo](references/shark-input.jpg) from the cloned `references` folder.
2. Set **Processing mode** to **Color correction only** and **Correction preset** to **Auto**. Leave the intensity at **100%**. Auto estimates the correction from each photo.
3. Toggle **View original** to compare the shark’s flank, the seagrass and the open water. Tap **Process batch** to create a separate JPEG. Compare it with [the Studio export](references/shark-studio-auto.jpg).

The [reference guide](references/README.md) has the turtle and diver pairs, the processing history we know, and specific details to inspect in each scene. Several input photos had already been edited. Use them to compare what Studio changes.

When you select two or more files together in **Select media**, **Download originals ZIP** saves the latest selection (including videos) in one folder. After batch processing, **Download results ZIP** packages the successful photo exports still listed in Review & save. Both work offline and preserve the file bytes. Already-compressed JPEGs and MP4s usually take about the same space in a ZIP.

## Check shimmer in a video

1. Open **Video → Select video**. Try the included [three-second synthetic clip](references/synthetic-motion.mp4) to learn the controls, or choose a locally stored dive video to judge underwater detail.
2. Pause at the moment of interest and tap **Compare 2 seconds**. The sample starts at the playhead, or uses the last two seconds if you are near the end. It pairs each source frame with the same frame after **Reduce blue haze**, initially at **75%**.
3. During playback, tap **Show original** and **Show corrected**. Follow one patch of sand or seagrass and watch whether its glints occur at the same moments. **Save sample** keeps the paired, silent MP4 and displays its size before sharing.

Under **Export range**, leave **Whole video** selected or choose **Trim a highlight**. Scrub the original and use **Set start at playhead** and **Set end at playhead**, or enter times in seconds. The app shows the selected duration and estimated output size. Select **Touch-up + smaller sharing copy** and tap **Process video** to save a separate MP4.

Studio imposes no fixed duration, file-size or total-frame limit on video export. Keep the app open and the source downloaded on your device. Available storage, browser memory, and processing speed limit what your phone can finish. Supported sources are standard SDR H.264 or 8-bit HEVC in MP4/MOV, up to 4K and 60 fps, with optional AAC audio. Actual codec support depends on the device.

## Android beta and GitHub tests

Android uses the same installable web app. Open an authorized HTTPS deployment in Chrome and choose the install option in the browser menu. Launch the installed app online once and wait for **Offline ready**. The current hosted site is owner-private. A tester needs access to a deployment to install from its URL.

The [Android web app workflow](https://github.com/jtdelosh-ops/Dive-Studio/actions/workflows/android-beta.yml) runs on pushes to main, pull requests and manual runs. It builds the web app, runs the Node tests and opens the build in Chrome on an Android 16 emulator. It stops the web server, restarts Chrome and checks offline JPEG correction and full and trimmed MP4 exports with AAC using synthetic media. If Android Chrome lacks the H.264 encoder, the test checks the app’s unsupported-device message and independently probes the codec profiles. The run summary records whether Android actually exported video. A separate desktop Chrome check always requires both MP4 exports to succeed.

Open a successful run and download **dive-studio-android-web** under **Artifacts** for the tested static files. Serve those files over HTTPS for browser installation. The workflow does not publish a website or a Play Store package. Home-screen installation, the system media picker, saving to Downloads, sharing, and sustained video performance still need a real-phone test.

## Install on iPhone

Serve the contents of `dist/` from a static **HTTPS** address your iPhone can reach. The desktop preview binds to the computer’s loopback address. Keep the filenames and directory structure intact and serve `sw.js` as JavaScript.

In Safari, open that HTTPS address, tap **Share → Add to Home Screen**, enable **Open as Web App** if offered, and tap **Add**. Launch from the new icon while online and wait for **Offline ready**. Save the photos or clips you want to test to the phone before disconnecting. For an existing installation, use **Check for update**.

## Where to make a change

| If you want to change… | Start here |
| --- | --- |
| Photo color, video color or shadow handling | [Color engine](public/engine.js) and its [tests](test/) |
| Video timing, AAC preservation, compression or motion samples | [Video processing](public/video-engine.js) and [input checks](public/video-guards.js) |
| The photo and video controls | [Page](public/index.html), [photo controls](public/app.js) and [video controls](public/video-ui.js) |
| Offline installation and updates | [Build script](build.mjs) and [service worker template](service-worker.template.js) |

A good first contribution is a reproducible observation about the seagrass shimmer. Include the app version, device/browser, input’s prior processing if known, preset and intensity, and the time in the clip. The comparison MP4 is resized and encoded, so use the camera original on the phone for the closest look at fine detail.

The browser bundle includes Mediabunny 1.66.5. Its [license](public/mediabunny-license.txt) and [source package details](public/mediabunny-source.txt) are included. Only the files built into `dist/` belong on the web host.

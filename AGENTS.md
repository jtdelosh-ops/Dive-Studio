# Working on Dive Studio

Run `node --test` and `node build.mjs` after changing the app. For changes to the build, cache or media pipeline, test a cold offline launch and an export from the built files.

The files in `references/` were selected for public review. Keep additional personal media, device metadata, credentials and local QA exports outside Git. The offline installer and static web host use only the app assets selected by `build.mjs`.

Full video exports with AAC must preserve the complete audio packet sequence and presentation times, including encoder priming before time zero. Verify orientation, video timing and AAC content before offering a full export. The two-second motion comparison deliberately produces a silent file.

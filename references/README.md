# Reference media

Use the three input photos below to exercise the editor. The matching Auto JPEGs were exported in Chrome from **Studio 0.2.5 / Reef 1.7** using **Color correction only → Auto → 100%**. Every photo is 1280 × 960. The four supplied JPEGs keep their decoded pixels with EXIF, location and other ancillary metadata removed. The new Studio exports retain their standard sRGB profile.

| Scene | Input to load | Studio Auto export | What to inspect |
| --- | --- | --- | --- |
| Shark over seagrass | [Supplied shark](shark-input.jpg) | [Shark result](shark-studio-auto.jpg) | Look along the flank, tail base and lower fin. Watch for an abrupt shift from blue into gray while the open water stays blue. The supplied frame’s earlier processing history is uncertain. |
| Turtle on seagrass | [Oceanic-corrected turtle](turtle-oceanic.jpg) | [Turtle result](turtle-studio-auto.jpg) | Look for shell markings and separate blades of grass in the shadows. This pair measures an additional Studio pass over an Oceanic-corrected still. The uncorrected turtle photo was unavailable. |
| Diver above reef | [Diver Photo 1](diver-photo-1.jpg) | [Diver result](diver-studio-auto.jpg) | Compare the diver’s fins and legs, bright highlights, green foreground and distant blue water. Earlier processing of Photo 1 was not established. |

[The diver’s Photo 2](diver-photo-2-studio.jpg) is the same scene. The owner identified it as an earlier Studio export. Its preset and strength are unknown. The **Diver result** above uses the documented current settings.

## Motion and audio check

[Download the synthetic test clip](synthetic-motion.mp4) (440 KB). It contains three seconds of a moving test pattern at 640 × 360 and 24 fps with an 880 Hz AAC test tone. It was generated locally with FFmpeg. Use it to check playback, sample alignment and the difference between a silent comparison and a full export with audio.

The shark **photo** and the shark **video** are different captures. The Oceanic video imported into Studio was uncorrected. Earlier shimmer measurements used a Studio-exported MP4 as input to a second correction. For a one-pass comparison, choose your camera original in **Video**.

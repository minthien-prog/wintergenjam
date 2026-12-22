# Story illustration · Direct the moment before drawing it

Read the relevant beat in [the story](../../../../STORY.md) or the current script. A still should tell the player something they can infer through observation. Start with a fresh arrangement when the user asks for a new composition. Attach only the requested identity or style sources. A previous frame is useful for an explicit continuity edit. Keep [historical comparisons](visual-comparison.md) separate from generation inputs.

## Before generating

Build a short brief from the following decisions. Translate each into something visible.

1. **Narrative.** Write what happened a second ago, what has stopped, and what a player can learn without dialogue. Protect later reveals.
2. **Ownership.** For each visible object name its owner or user, its ordinary use and its job in the picture. Jobs include revealing character, showing elapsed time, grounding an action, providing scale or directing the eye. Furniture can simply support weight. Remove filler and repeated symbols.
3. **History.** Show only habits and people the player should know about at this point. Show use through compression, overlap, displaced objects and gaps, including where somebody has chosen to stop tidying.
4. **Composition.** Block three big value masses and choose a route for the eye. Use sightlines, perspective, cropped foreground and repeated shapes to move between them. Give the strongest small contrast to the action. Keep the second discovery readable. Check any real interface footprint. Compose a single borderless 16:9 frame with crop room at the edges.
5. **Acting.** Specify where weight rests, what each hand was doing, where the eyes have drifted and how an expression is changing. Set a bag down, bunch a cuff or displace a lock if the action explains it. Avoid a wardrobe pose.
6. **Colour.** Assign each major hue to a person, material, plane or light source. Choose one scarce accent. Let a motivated light cross adjacent materials differently. Group other colours into quieter families. Decide which accent could recur later and why.
7. **Continuity and restraint.** Identify the world, costume and motifs already known to the player. For waking Alice use the requested figure in the [wardrobe sheet](../../../../reference/art/reference/alice-waking-world-concepts.png). For Wonderland use [V6](alice-v6.png). Remove any detail whose absence improves the story.

## Working colour script

These roles guide art direction. Adjust proportions for each scene. Preserve readable skin, eyes and local costume colour.

| Family | Function |
| --- | --- |
| Petrol #263F49 and ink blackberry #30243D | Receding space and deep overlapping shapes. Separate a wall from a foreground edge. |
| Weathered sage #768D83 | The ordinary flat, on worn fabric or painted wood. |
| Porcelain #F2E5CB | Shared domestic surfaces and paper catching light. |
| Burgundy #84364C | Alice’s presence, especially design A. Echo it sparingly in her corrections. |
| Marigold #D8A34E | Lorina’s creative work. Reserve a small, distinct patch for something she chose. Keep generic lamplight less saturated. |
| Dusty periwinkle #909BC7 | Familiarity across worlds. Repeat through a specific material if it earns a place. |

## CG 01 · Mid-scroll

Keep the bedroom colours fixed across 01A and 01B. Alice in outfit A watches her raised phone in bed. Place cool screen reflections low on both lenses, clear of her pupils. As her eyes close the phone settles on the duvet. Shift the reflected light from her glasses to her fingers and bedding. Keep the article about hypnic jerks in live text. For the fall use three shots. 01C shows the entire falling bed in a quiet wide view while Alice sleeps. 01C2 holds level as Alice watches a window pass, cheek in hand. 01D cuts below the mattress as she looks down and grabs the edge. Use design A and the environment sheet as drawing and colour guides. Carry the headboard, rising feathers, bedding and tumbling phone across the cut.

## Fixed output for every story CG

Export an sRGB PNG at exactly 1920 × 1080. Keep original sources separate. Run `bash reference/scripts/export-cg.sh SOURCE.png reference/art/cg/1920x1080/NN-title.png` from the project root with ImageMagick. The [export script](../../../../reference/scripts/export-cg.sh) scales proportionally to cover, trims centrally and checks dimensions. Inspect the final crop and redraw if important content is clipped. Reference sheets and sprite atlases have their own sizes.

## Finish and review

Apply the [surface rendering standard](surfaces.md). Use clean digital cel shapes, tapered ink and a few structural lines on simple silhouettes. Keep small sharp edges near eyes, fingers and meaningful props. Simplify background materials into larger shapes. Let hard shadow boundaries describe planes. Use controlled reflected light rather than a global colour wash.

At thumbnail size, check the gesture and second discovery. In grayscale, check the three masses and whether the brightest object steals the scene. At full size inspect grip, joints, lens reflections, contact shadows, costume continuity and the provenance of any readable detail. Imagine removing Alice. Can the room still tell us who lived there? If it looks like stock decor, rebuild the relationships between objects before adding detail. Keep text and controls live.

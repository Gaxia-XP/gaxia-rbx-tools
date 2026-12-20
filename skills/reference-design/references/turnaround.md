# Turnarounds

Fit the asset. A sword may need front, edge and guard detail. For a bike include both sides when the drivetrain differs. A building may need a footprint, street elevation and roof view. Decide which side is visible, handedness, dimensions and moving clearances before generating.

For a full six-view PNG use a 3 × 2 grid with equal square cells. On the board request `size=1536x1024`. Check the actual output dimensions and layout, since a provider may interpret only the aspect ratio.

> One consistent [subject], [style, shape, counts, palette, part boundaries, asymmetric features]. Use [source roles]. Same pose and proportions in every cell. Three columns and two rows, equal cells, quiet neutral background, clear margins around the entire subject. Top row elevated front three-quarter, orthographic side with front pointing right, straight front. Bottom row overhead with front right, underside with front right, straight rear. Preserve visible and hidden parts correctly. No labels, scenery or text.

Mark which views govern disputed features. Use front for spacing, side for length and height, top for width, rear and bottom for attachment depth. Normalize measurements within each view. Front and rear should agree on width and left/right features should reverse as the camera turns. Record the actual prompt and any decisions on unseen surfaces. Send the exact layout to [reference matching](../../reference-matching/SKILL.md).

import { dropPin } from './dropPin.js';
import { heightBands } from './heightBands.js';
import { telemetry } from './telemetry.js';

/**
 * Your own features go here. A plugin is { id, setup(app) }, and app gives it everything:
 *   app.viewer   app.events   app.layers   app.camera   app.picker   app.tools   app.inspector   app.hud
 * The three below are small working examples of a tool, a shader and telemetry. Delete what you do not need.
 */
export const plugins = [dropPin, heightBands, telemetry];

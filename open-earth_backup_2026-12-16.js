/* ============================================================================
   Open Earth - World tab: the 3D Earth
   Engine: CesiumJS (free, open source), loaded the first time the World tab is shown.

   PHOTOREAL 3D (the same textured 3D cities Google Earth uses)
   Fill in ONE of these two keys. With both empty, Open Earth uses free open data:
   satellite photos, real ground height, real building footprints and heights,
   with photo roofs and drawn walls.

   GOOGLE_MAPS_KEY   Google Cloud key with "Map Tiles API" and "Geocoding API" turned on.
                     This page is public, so restrict the key to your own website
                     addresses and set a daily quota in the Google Cloud console.
   CESIUM_ION_TOKEN  Token from a Cesium ion account (the free plan is non-commercial only).
   ============================================================================ */
(function () {
    'use strict';

    var GOOGLE_MAPS_KEY = '';
    var CESIUM_ION_TOKEN = '';

    var CESIUM_URL = 'https://cdn.jsdelivr.net/npm/cesium@1.148.1/Build/Cesium/';
    var PMTILES_URL = 'https://cdn.jsdelivr.net/npm/pmtiles@4.5.0/+esm';
    var PHOTO_URL = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?blankTile=false';
    var HEIGHT_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
    var OSM_URL = 'https://tiles.openfreemap.org/planet';
    var OVERTURE_LIST = 'https://stac.overturemaps.org/catalog.json';
    var OVERTURE_URL = 'https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/{release}/buildings.pmtiles';

    var win = document.querySelector('.Open_Earth');
    var box = win.querySelector('.Open_Earth_Globe');
    var message = win.querySelector('.Open_Earth_Message');
    var statusText = win.querySelector('.Open_Earth_Status');
    var credits = win.querySelector('.Open_Earth_Credits');
    var help = win.querySelector('.Open_Earth_Help');
    var compassNeedle = win.querySelector('.Open_Earth_Compass_Needle');
    var tiltButton = win.querySelector('.Open_Earth_Tilt_Button');
    var searchInput = win.querySelector('.Open_Earth_Search input');

    var C = null;            // the Cesium library
    var widget = null, scene = null, camera = null;
    var photoreal = null;    // Google's textured 3D tiles, when a key is set
    var starting = false, ready = false, whenReady = [];
    var PI = Math.PI, RAD = PI / 180, EARTH = 40075016.686, R = 6378137;

    var clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
    var fill = function (url, z, x, y) { return url.replace('{z}', z).replace('{x}', x).replace('{y}', y); };
    var lonToX = function (lon, z) { return (lon + PI) / (2 * PI) * Math.pow(2, z); };
    var latToY = function (lat, z) {
        lat = clamp(lat, -1.4844, 1.4844);
        return (1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / PI) / 2 * Math.pow(2, z);
    };
    var xToLon = function (x, z) { return x / Math.pow(2, z) * 2 * PI - PI; };
    var yToLat = function (y, z) { return Math.atan(Math.sinh(PI * (1 - 2 * y / Math.pow(2, z)))); };
    var hash = function (x, y) {
        var h = Math.imul(x | 0, 73856093) ^ Math.imul(y | 0, 19349663);
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    };

    // keeps the newest answers of a loader, forgets failed ones so they can be tried again
    var remember = function (limit, load) {
        var map = new Map();
        return function (z, x, y) {
            var key = z + '/' + x + '/' + y, hit = map.get(key);
            if (hit) { map.delete(key); map.set(key, hit); return hit; }
            hit = load(z, x, y);
            map.set(key, hit);
            hit.catch(function () { map.delete(key); });
            if (map.size > limit) { map.delete(map.keys().next().value); }
            return hit;
        };
    };

    // ---- messages ----
    var messageTimer = null;
    var hideMessage = function () { clearTimeout(messageTimer); message.classList.remove('Open_Earth_Message_Shown'); };
    var showMessage = function (text, ms) {
        clearTimeout(messageTimer);
        message.textContent = text;
        message.classList.add('Open_Earth_Message_Shown');
        if (ms) { messageTimer = setTimeout(hideMessage, ms); }
    };

    // =====================================================================
    //  DATA
    // =====================================================================

    // ---- vector tile reader: returns { layer: { extent, features: [{ type, props, lines }] } } ----
    var readVectorTile = function (buffer, wanted) {
        var b = new Uint8Array(buffer), view = new DataView(b.buffer, b.byteOffset, b.byteLength), p = 0, out = {};
        var text = new TextDecoder();
        var varint = function () {
            var r = 0, m = 1, c;
            do { c = b[p++]; r += (c & 127) * m; m *= 128; } while (c > 127);
            return r;
        };
        var skip = function (wire) {
            if (wire === 0) { varint(); } else if (wire === 1) { p += 8; } else if (wire === 2) { var n = varint(); p += n; } else { p += 4; }
        };
        var string = function () { var n = varint(), s = text.decode(b.subarray(p, p + n)); p += n; return s; };
        var value = function (end) {
            var v = null;
            while (p < end) {
                var t = varint(), f = t >> 3;
                if (f === 1) { v = string(); }
                else if (f === 2) { v = view.getFloat32(p, true); p += 4; }
                else if (f === 3) { v = view.getFloat64(p, true); p += 8; }
                else if (f === 4 || f === 5) { v = varint(); }
                else if (f === 6) { v = varint(); v = v % 2 ? -(v + 1) / 2 : v / 2; }
                else if (f === 7) { v = !!varint(); }
                else { skip(t & 7); }
            }
            return v;
        };
        var readLayer = function (end) {
            var name = '', extent = 4096, keys = [], values = [], raw = [], n, e;
            while (p < end) {
                var t = varint(), f = t >> 3;
                if (f === 1) { name = string(); }
                else if (f === 2) { n = varint(); raw.push(p, p + n); p += n; }
                else if (f === 3) { keys.push(string()); }
                else if (f === 4) { n = varint(); e = p + n; values.push(value(e)); p = e; }
                else if (f === 5) { extent = varint(); }
                else { skip(t & 7); }
            }
            if (wanted.indexOf(name) < 0) { return; }
            var features = [];
            for (var i = 0; i < raw.length; i += 2) {
                p = raw[i];
                var feature = { type: 0, props: {}, lines: [] };
                while (p < raw[i + 1]) {
                    var ft = varint(), ff = ft >> 3;
                    if (ff === 2) {
                        n = varint(); e = p + n;
                        while (p < e) { var k = keys[varint()]; feature.props[k] = values[varint()]; }
                    } else if (ff === 3) { feature.type = varint(); }
                    else if (ff === 4) {
                        n = varint(); e = p + n;
                        var x = 0, y = 0, line = null;
                        while (p < e) {
                            var c = varint(), cmd = c & 7, count = c >> 3;
                            if (cmd === 7) { continue; }
                            while (count--) {
                                var dx = varint(), dy = varint();
                                x += (dx >> 1) ^ -(dx & 1); y += (dy >> 1) ^ -(dy & 1);
                                if (cmd === 1) { line = []; feature.lines.push(line); }
                                line.push(x, y);
                            }
                        }
                    } else { skip(ft & 7); }
                }
                features.push(feature);
            }
            out[name] = { extent: extent, features: features };
        };
        while (p < b.length) {
            var tag = varint();
            if (tag >> 3 === 3) { var n = varint(), end = p + n; readLayer(end); p = end; } else { skip(tag & 7); }
        }
        return out;
    };

    // ---- ground height ----
    // places where dry land really is below sea level; everywhere else the sea floor is drawn at sea level
    var LOW_LAND = [[35, 30.5, 36, 33.2], [-117.4, 35.6, -116.2, 37], [-116.4, 32.7, -115.2, 33.8], [46, 36, 55, 48], [88, 42, 90, 43.5], [40, 11.5, 42, 14.8], [26, 28.8, 29, 30.6], [3.3, 51.2, 7.2, 53.6]];
    var loadHeights = remember(140, function (z, x, y) {
        return fetch(fill(HEIGHT_URL, z, x, y)).then(function (r) {
            if (!r.ok) { throw new Error('no heights'); }
            return r.blob();
        }).then(function (blob) {
            return createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
        }).then(function (image) {
            var canvas = document.createElement('canvas');
            canvas.width = canvas.height = 256;
            var ctx = canvas.getContext('2d', { willReadFrequently: true });
            ctx.drawImage(image, 0, 0);
            image.close();
            var d = ctx.getImageData(0, 0, 256, 256).data, out = new Float32Array(65536);
            var lon = xToLon(x + 0.5, z) / RAD, lat = yToLat(y + 0.5, z) / RAD;
            var low = z > 5 && LOW_LAND.some(function (a) { return lon > a[0] && lon < a[2] && lat > a[1] && lat < a[3]; });
            for (var i = 0, j = 0; i < 65536; i++, j += 4) {
                var h = d[j] * 256 + d[j + 1] + d[j + 2] / 256 - 32768;
                out[i] = h < 0 && !low ? 0 : h;
            }
            return out;
        });
    });
    var readHeight = function (grid, px, py) {
        px = clamp(px - 0.5, 0, 254.999); py = clamp(py - 0.5, 0, 254.999);
        var x = px | 0, y = py | 0, fx = px - x, fy = py - y, i = y * 256 + x;
        return (grid[i] * (1 - fx) + grid[i + 1] * fx) * (1 - fy) + (grid[i + 256] * (1 - fx) + grid[i + 257] * fx) * fy;
    };
    var GRID = 33;
    // Cesium asks for latitude / longitude squares (so the poles are covered); the height pictures are web-map squares
    var terrainTile = function (x, y, level) {
        var z = Math.min(level + 1, 14), s = Math.pow(2, level + 1 - z), X = Math.floor(x / s), count = Math.pow(2, z), span = PI / Math.pow(2, level), north = PI / 2 - y * span;
        var rows = [], need = {}, j;
        for (j = 0; j < GRID; j++) {
            var lat = north - span * j / (GRID - 1), my = Math.abs(lat) > 1.4844 ? -1 : clamp(latToY(lat, z), 0, count - 1e-6);
            rows.push(my);
            if (my >= 0) { need[Math.floor(my)] = null; }
        }
        return Promise.all(Object.keys(need).map(function (Y) {
            return loadHeights(z, X, +Y).then(function (grid) { need[Y] = grid; }, function () { /* no heights here: flat */ });
        })).then(function () {
            var out = new Float32Array(GRID * GRID), ox = (x / s - X) * 256, step = 256 / s / (GRID - 1);
            for (j = 0; j < GRID; j++) {
                var my = rows[j], grid = my >= 0 ? need[Math.floor(my)] : null;
                if (grid) { for (var i = 0; i < GRID; i++) { out[j * GRID + i] = readHeight(grid, ox + i * step, (my % 1) * 256); } }
            }
            return out;
        });
    };
    var groundAt = function (lon, lat) {
        var x = lonToX(lon, 14), y = latToY(lat, 14);
        return loadHeights(14, Math.floor(x), Math.floor(y)).then(function (g) {
            return readHeight(g, (x % 1) * 256, (y % 1) * 256);
        }, function () { return 0; });
    };

    // ---- OpenStreetMap: names, borders, woods, parks ----
    var osmTemplate = null;
    var loadOsm = remember(160, function (z, x, y) {
        osmTemplate = osmTemplate || fetch(OSM_URL).then(function (r) { return r.json(); }).then(function (j) { return j.tiles[0]; });
        osmTemplate.catch(function () { osmTemplate = null; });
        return osmTemplate.then(function (t) { return fetch(fill(t, z, x, y)); }).then(function (r) {
            if (r.status === 404 || r.status === 204) { return {}; }
            if (!r.ok) { throw new Error('no map'); }
            return r.arrayBuffer().then(function (a) {
                return readVectorTile(a, ['place', 'water_name', 'transportation_name', 'boundary', 'landcover', 'water', 'building']);
            });
        });
    });

    // ---- buildings: Overture Maps (OpenStreetMap + Microsoft + Google + Esri footprints), newest release first ----
    var overture = null;
    var openOverture = function () {
        overture = overture || Promise.all([import(PMTILES_URL), fetch(OVERTURE_LIST).then(function (r) { return r.json(); })]).then(function (got) {
            var releases = got[1].links.map(function (l) { return (l.href.match(/(\d{4}-\d\d-\d\d\.\d+)\/catalog/) || [])[1]; }).filter(Boolean).sort().reverse();
            var tryNext = function () {
                if (!releases.length) { throw new Error('no building archive'); }
                var archive = new got[0].PMTiles(OVERTURE_URL.replace('{release}', releases.shift()));
                return archive.getHeader().then(function () { return archive; }, tryNext);
            };
            return tryNext();
        });
        overture.catch(function (error) { console.warn('Open Earth: building archive', error); setTimeout(function () { overture = null; }, 15000); });
        return overture;
    };
    var loadBuildings = function (x, y) {
        return openOverture().then(function (archive) { return archive.getZxy(14, x, y); }).then(function (tile) {
            return tile ? readVectorTile(tile.data, ['building', 'building_part']) : {};
        }).catch(function () {
            return loadOsm(14, x, y).then(function (t) { return { building: t.building }; });
        });
    };

    // =====================================================================
    //  CAMERA  -  the pose below is the truth, Cesium's camera just follows it
    // =====================================================================
    var pose = { lon: -40 * RAD, lat: 25 * RAD, h: 2.6e7, heading: 0, pitch: -PI / 2 };
    var FLOOR = 2.5, CEILING = 6e7;

    var frame = function (lon, lat) {
        var sl = Math.sin(lon), cl = Math.cos(lon), sp = Math.sin(lat), cp = Math.cos(lat);
        return { e: new C.Cartesian3(-sl, cl, 0), n: new C.Cartesian3(-sp * cl, -sp * sl, cp), u: new C.Cartesian3(cp * cl, cp * sl, sp) };
    };
    var mix = function (a, x, b, y, c, z) {
        return new C.Cartesian3(a.x * x + b.x * y + (c ? c.x * z : 0), a.y * x + b.y * y + (c ? c.y * z : 0), a.z * x + b.z * y + (c ? c.z * z : 0));
    };
    var sub = function (a, b) { return new C.Cartesian3(a.x - b.x, a.y - b.y, a.z - b.z); };
    var dot = function (a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; };
    var cross = function (a, b) { return new C.Cartesian3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x); };
    var length = function (a) { return Math.sqrt(dot(a, a)); };
    var unit = function (a) { var l = length(a) || 1; return new C.Cartesian3(a.x / l, a.y / l, a.z / l); };
    var spin = function (v, axis, angle) { // turn v around a unit axis
        var c = Math.cos(angle), s = Math.sin(angle), k = dot(axis, v) * (1 - c), x = cross(axis, v);
        return new C.Cartesian3(v.x * c + x.x * s + axis.x * k, v.y * c + x.y * s + axis.y * k, v.z * c + x.z * s + axis.z * k);
    };

    var view = function (p) {
        var f = frame(p.lon, p.lat), sh = Math.sin(p.heading), ch = Math.cos(p.heading), sp = Math.sin(p.pitch), cp = Math.cos(p.pitch);
        var right = mix(f.e, ch, f.n, -sh), dir = mix(f.e, cp * sh, f.n, cp * ch, f.u, sp);
        return { pos: C.Cartesian3.fromRadians(p.lon, p.lat, p.h), dir: dir, right: right, up: cross(right, dir), f: f };
    };
    var poseFrom = function (p, pos, dir, right) {
        var g = C.Cartographic.fromCartesian(pos);
        if (!g) { return; }
        p.lon = g.longitude; p.lat = g.latitude; p.h = g.height;
        if (dir) {
            var f = frame(p.lon, p.lat);
            p.heading = Math.atan2(-dot(right, f.n), dot(right, f.e));
            p.pitch = Math.asin(clamp(dot(dir, f.u), -1, 1));
        }
    };
    var ray = function (v, x, y) {
        var ty = Math.tan(camera.frustum.fovy / 2), tx = ty * box.clientWidth / box.clientHeight;
        return unit(mix(v.dir, 1, v.right, (x / box.clientWidth * 2 - 1) * tx, v.up, (1 - y / box.clientHeight * 2) * ty));
    };
    var surfaceHeight = function (lon, lat) {
        var g = new C.Cartographic(lon, lat), h;
        try { h = photoreal ? photoreal.getHeight(g, scene) : scene.globe.getHeight(g); } catch (e) { h = undefined; }
        return h;
    };
    var pixelSize = function (distance) { return distance * 2 * Math.tan(camera.frustum.fovy / 2) / box.clientHeight; };

    var apply = function () {
        pose.lat = clamp(pose.lat, -89.5 * RAD, 89.5 * RAD);
        pose.lon = C.Math.negativePiToPi(pose.lon);
        pose.heading = C.Math.zeroToTwoPi(pose.heading);
        pose.pitch = clamp(pose.pitch, -PI / 2, 85 * RAD);
        if (pose.h < 12000) {
            var ground = surfaceHeight(pose.lon, pose.lat);
            if (ground !== undefined && pose.h < ground + FLOOR) { pose.h = ground + FLOOR; }
        }
        pose.h = clamp(pose.h, -450, CEILING);
        camera.setView({ destination: C.Cartesian3.fromRadians(pose.lon, pose.lat, pose.h), orientation: { heading: pose.heading, pitch: pose.pitch, roll: 0 } });
        scene.requestRender();
        viewChanged();
    };
    var readCamera = function () {
        poseFrom(pose, camera.positionWC);
        pose.heading = camera.heading; pose.pitch = camera.pitch;
    };

    // the point of the world under a pixel (undefined = sky)
    var pick = function (x, y) {
        var at = new C.Cartesian2(x, y), hit;
        if (pose.h < 60000 && scene.pickPositionSupported) {
            try { hit = scene.pickPosition(at); } catch (e) { hit = undefined; }
            if (hit) {
                var g = C.Cartographic.fromCartesian(hit);
                if (!g || g.height < -600 || g.height > 9500 || C.Cartesian3.distance(hit, camera.positionWC) < 0.5) { hit = undefined; }
            }
        }
        if (!hit && !photoreal) { hit = scene.globe.pick(camera.getPickRay(at), scene); }
        return hit || camera.pickEllipsoid(at, C.Ellipsoid.WGS84);
    };
    // the point to turn around: what is under the cursor, or the ground ahead when that is the sky or very far away
    var pivotAt = function (x, y) {
        var hit = pick(x, y), above = Math.max(20, pose.h - (surfaceHeight(pose.lon, pose.lat) || 0));
        if (hit && C.Cartesian3.distance(hit, camera.positionWC) < above * 12) { return hit; }
        var v = view(pose), flat = mix(v.f.n, Math.cos(pose.heading), v.f.e, Math.sin(pose.heading));
        return mix(v.pos, 1, flat, above * 3, v.f.u, -above);
    };

    // move the camera over the globe until world point T sits under pixel x, y (heading, tilt and height stay the same)
    var slide = function (p, T, x, y) {
        var r = length(T), q = { lon: p.lon, lat: p.lat, h: p.h, heading: p.heading, pitch: p.pitch };
        for (var i = 0; i < 20; i++) {
            var v = view(q), d = ray(v, x, y), b = dot(v.pos, d), disc = b * b - dot(v.pos, v.pos) + r * r;
            if (disc < 0 || dot(v.pos, v.pos) <= r * r) { return false; }
            var t = -b - Math.sqrt(disc);
            if (t <= 0 || t > 4 * C.Cartesian3.distance(v.pos, T) + 10) { return false; }
            var Q = mix(v.pos, 1, d, t), axis = cross(Q, T), s = length(axis) / (r * r);
            if (s * r < pixelSize(t) * 0.02) { break; }
            var g = C.Cartographic.fromCartesian(spin(v.pos, unit(axis), Math.asin(clamp(s, 0, 1))));
            if (Math.abs(g.latitude) > 89 * RAD) { return false; }
            q.lon = g.longitude; q.lat = g.latitude;
        }
        p.lon = q.lon; p.lat = q.lat;
        return true;
    };
    // move along the ground, in metres, seen from the camera (right, forward)
    var stroll = function (right, forward) {
        var sh = Math.sin(pose.heading), ch = Math.cos(pose.heading), k = 1 / (R + Math.max(0, pose.h) * 0);
        pose.lat += (forward * ch - right * sh) * k;
        pose.lon += (forward * sh + right * ch) * k / Math.max(0.05, Math.cos(pose.lat));
    };
    // zoom towards world point T, keeping it under pixel x, y. factor < 1 goes closer
    var dolly = function (factor, T, x, y) {
        var v = view(pose), away = sub(v.pos, T), d = length(away);
        if (factor < 1 && d * factor < 5) { return false; }
        if (factor > 1 && pose.h * factor > CEILING) { return false; }
        poseFrom(pose, mix(T, 1, away, factor));
        if (factor > 1 && pose.h > 1.5e6) { // the globe swings back to the middle on the way out to space
            pose.pitch += (-PI / 2 - pose.pitch) * Math.min(1, (factor - 1) * 3);
        }
        if (factor < 1 || pose.h < 4e6) { slide(pose, T, x, y); }
        return true;
    };
    // turn and tilt around world point T
    var MAX_TILT = -1.5 * RAD;
    var orbit = function (turn, tilt, T) {
        var v = view(pose), up = C.Ellipsoid.WGS84.geodeticSurfaceNormal(T), away = sub(v.pos, T);
        tilt = clamp(tilt, -PI / 2 - pose.pitch, Math.max(0, MAX_TILT - pose.pitch));
        var pos = spin(away, v.right, tilt), dir = spin(v.dir, v.right, tilt), right = v.right;
        if (tilt > 0) { // stop before the camera goes into the ground
            var g = C.Cartographic.fromCartesian(mix(T, 1, pos, 1)), low = surfaceHeight(g.longitude, g.latitude);
            if (low !== undefined && g.height < low + FLOOR + 1) { pos = away; dir = v.dir; }
        }
        poseFrom(pose, mix(T, 1, spin(pos, up, -turn), 1), spin(dir, up, -turn), spin(right, up, -turn));
    };

    // =====================================================================
    //  NAVIGATION  -  same mouse and keys as Google Earth
    // =====================================================================
    var keys = {}, keyTurn = 0, keyTilt = 0, keyX = 0, keyY = 0, keyZoom = 0, keyRise = 0;
    var zoomLeft = 0, zoomSpot = null;      // zoom still to be played out
    var drag = null, throwing = null;       // mouse drag, and the glide after letting go
    var turnTo = null;                      // smooth turn to a heading and tilt
    var flying = false;
    var fingers = new Map(), pinch = null;
    var cursor = null, lastRight = null;

    var stopAll = function () {
        zoomLeft = 0; throwing = null; turnTo = null; keyTurn = keyTilt = keyX = keyY = keyZoom = keyRise = 0;
        if (flying) { flying = false; camera.cancelFlight(); readCamera(); }
    };
    var addZoom = function (amount, x, y) { // amount > 0 goes closer
        throwing = null; turnTo = null;
        if (flying) { stopAll(); }
        if (!zoomSpot || Math.abs(zoomSpot.x - x) > 3 || Math.abs(zoomSpot.y - y) > 3 || Math.abs(zoomLeft) < 0.002) {
            zoomSpot = { x: x, y: y, T: pivotOrSpace(x, y) };
        }
        zoomLeft = clamp(zoomLeft + amount, -4, 4);
    };
    var pivotOrSpace = function (x, y) {
        if (pose.h > 1e6) { // cursor beside the globe: zoom to the middle
            return pick(x, y) || pick(box.clientWidth / 2, box.clientHeight / 2) || C.Cartesian3.fromRadians(pose.lon, pose.lat, 0);
        }
        var hit = pick(x, y);
        return hit || pivotAt(x, y);
    };
    var middle = function () { return { x: box.clientWidth / 2, y: box.clientHeight / 2 }; };
    var turnSmoothly = function (heading, pitch, ms) {
        stopAll();
        var m = middle(), T = pick(m.x, m.y);
        if (!T || (pose.pitch > -8 * RAD)) { T = pivotAt(m.x, m.y); }
        turnTo = { heading: heading === null ? pose.heading : heading, pitch: pitch === null ? pose.pitch : pitch, T: T, t: 0, ms: ms || 700, h0: pose.heading, p0: pose.pitch, dh: 0, dp: 0 };
        turnTo.dh = C.Math.negativePiToPi(turnTo.heading - pose.heading);
        turnTo.dp = turnTo.pitch - pose.pitch;
    };
    var flyTo = function (lon, lat, range, heading, pitch, seconds, ground) {
        stopAll();
        var T = C.Cartesian3.fromRadians(lon, lat, ground || 0), f = frame(lon, lat), flat = mix(f.n, Math.cos(heading), f.e, Math.sin(heading));
        var pos = mix(T, 1, flat, -range * Math.cos(pitch), f.u, -range * Math.sin(pitch));
        flying = true;
        camera.flyTo({
            destination: pos, orientation: { heading: heading, pitch: pitch, roll: 0 }, duration: seconds,
            complete: function () { flying = false; readCamera(); apply(); }
        });
    };
    var spaceRange = function () { return R / Math.sin(Math.min(camera.frustum.fovy, camera.frustum.fovy * box.clientWidth / box.clientHeight) / 2) * 1.12; };

    var place = function (e) { var r = box.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

    var startPinch = function () {
        var f = Array.from(fingers.values());
        var mx = (f[0].x + f[1].x) / 2, my = (f[0].y + f[1].y) / 2;
        pinch = { d: Math.hypot(f[1].x - f[0].x, f[1].y - f[0].y), a: Math.atan2(f[1].y - f[0].y, f[1].x - f[0].x), x: mx, y: my, T: pivotOrSpace(mx, my), mode: null, sx: mx, sy: my };
        pinch.sd = pinch.d; pinch.sa = pinch.a;
    };
    var movePinch = function () {
        var f = Array.from(fingers.values());
        var mx = (f[0].x + f[1].x) / 2, my = (f[0].y + f[1].y) / 2, d = Math.max(10, Math.hypot(f[1].x - f[0].x, f[1].y - f[0].y)), a = Math.atan2(f[1].y - f[0].y, f[1].x - f[0].x);
        if (!pinch.mode) {
            var slid = Math.abs(my - pinch.sy), spread = Math.abs(d - pinch.sd), turned = Math.abs(C.Math.negativePiToPi(a - pinch.sa)) * d / 2;
            if (Math.max(slid, spread, turned) < 10) { return; }
            pinch.mode = slid > spread * 1.5 && slid > turned * 1.5 && Math.abs(Math.sin(a)) < 0.6 ? 'tilt' : 'zoom';
            if (pinch.mode === 'tilt') { var m = middle(); pinch.T = pivotAt(m.x, m.y); }
        }
        if (pinch.mode === 'tilt') { orbit(0, -(my - pinch.y) * 0.005, pinch.T); }
        else {
            orbit(-C.Math.negativePiToPi(a - pinch.a), 0, pinch.T);
            dolly(pinch.d / d, pinch.T, mx, my);
            slide(pose, pinch.T, mx, my);
        }
        pinch.d = d; pinch.a = a; pinch.x = mx; pinch.y = my;
        apply();
    };

    var startDrag = function (e, at) {
        // left = move. Shift or wheel button = turn and tilt. Ctrl = look around. Right = zoom (up / down) or turn (left / right)
        var kind = e.button === 1 || (e.button === 0 && e.shiftKey) ? 'orbit' : e.button === 2 ? 'right' : e.ctrlKey || e.metaKey ? 'look' : 'pan';
        drag = { kind: kind, id: e.pointerId, button: e.button, x: at.x, y: at.y, sx: at.x, sy: at.y, moved: false, trail: [] };
        if (kind === 'pan') {
            drag.T = pick(at.x, at.y);
            drag.d = drag.T ? C.Cartesian3.distance(drag.T, camera.positionWC) : Math.max(50, pose.h);
        }
        else if (kind === 'orbit') { drag.T = pivotAt(at.x, at.y); }
        else if (kind === 'right') { drag.T = pivotOrSpace(at.x, at.y); }
    };
    var panTo = function (x, y) {
        if (drag.T && slide(pose, drag.T, x, y)) { return; }
        // near the horizon or beside the globe there is nothing to hold on to: move by the same number of pixels instead
        var size = Math.min(pixelSize(Math.min(drag.d, Math.max(60, pose.h * 6))), PI * R / box.clientHeight * 0.8);
        stroll(-(x - drag.x) * size, (y - drag.y) * size);
        drag.T = null;
    };
    var moveDrag = function (at) {
        var dx = at.x - drag.x, dy = at.y - drag.y;
        if (!drag.moved && Math.hypot(at.x - drag.sx, at.y - drag.sy) < 3) { return; }
        if (!drag.moved) { drag.moved = true; box.classList.add('Open_Earth_Grabbing'); }
        if (drag.kind === 'pan') {
            var lon = pose.lon, lat = pose.lat, now = performance.now();
            panTo(at.x, at.y);
            drag.trail.push({ t: now, lon: C.Math.negativePiToPi(pose.lon - lon), lat: pose.lat - lat });
            while (drag.trail.length && now - drag.trail[0].t > 100) { drag.trail.shift(); }
        } else if (drag.kind === 'orbit') { orbit(dx * 0.006, dy * 0.005, drag.T); }
        else if (drag.kind === 'look') {
            var k = camera.frustum.fovy / box.clientHeight;
            pose.heading -= dx * k; pose.pitch = clamp(pose.pitch + dy * k, -PI / 2, 85 * RAD);
        } else if (drag.kind === 'right') {
            if (!drag.axis) { drag.axis = Math.abs(at.x - drag.sx) > Math.abs(at.y - drag.sy) * 1.5 ? 'turn' : 'zoom'; }
            if (drag.axis === 'turn') { orbit(dx * 0.006, 0, drag.T); }
            else { dolly(Math.exp(-dy * 0.008), drag.T, drag.sx, drag.sy); } // pull down = closer, push up = away
        }
        drag.x = at.x; drag.y = at.y;
        apply();
    };
    var endDrag = function () {
        box.classList.remove('Open_Earth_Grabbing');
        if (drag && drag.kind === 'pan' && drag.moved) {
            var now = performance.now(), t = drag.trail.filter(function (s) { return now - s.t < 100; });
            if (t.length > 1) { // let go while moving: the Earth keeps gliding
                var ms = Math.max(16, now - t[0].t), lon = 0, lat = 0;
                for (var i = 1; i < t.length; i++) { lon += t[i].lon; lat += t[i].lat; }
                throwing = { lon: lon / ms, lat: lat / ms };
            }
        }
        drag = null;
    };

    var listen = function () {
        box.addEventListener('contextmenu', function (e) { e.preventDefault(); });
        box.addEventListener('auxclick', function (e) { e.preventDefault(); });
        box.addEventListener('mousedown', function (e) { if (e.button === 1) { e.preventDefault(); } });
        box.addEventListener('pointerdown', function (e) {
            if (!ready || (e.target.closest && e.target.closest('a'))) { return; }
            if (document.activeElement && document.activeElement !== document.body) { document.activeElement.blur(); }
            stopAll();
            var at = place(e);
            try { box.setPointerCapture(e.pointerId); } catch (x) { /* the pointer is already gone */ }
            if (e.pointerType === 'touch') {
                fingers.set(e.pointerId, at);
                if (fingers.size === 2) { endDrag(); throwing = null; startPinch(); return; }
                if (fingers.size > 2) { return; }
            }
            if (!drag) { startDrag(e, at); }
        });
        box.addEventListener('pointermove', function (e) {
            if (!ready) { return; }
            var at = place(e);
            cursor = e.pointerType === 'touch' ? null : at;
            if (fingers.has(e.pointerId)) { fingers.set(e.pointerId, at); if (pinch && fingers.size >= 2) { movePinch(); return; } }
            if (drag && drag.id === e.pointerId) { moveDrag(at); } else { statusSoon(); }
        });
        var up = function (e) {
            if (!ready) { return; }
            var at = place(e);
            if (fingers.delete(e.pointerId) && pinch) {
                pinch = null;
                if (fingers.size === 1) { // one finger left: carry on moving with it
                    var rest = Array.from(fingers.entries())[0];
                    startDrag({ button: 0, pointerId: rest[0] }, rest[1]);
                }
                return;
            }
            if (!drag || drag.id !== e.pointerId) { return; }
            var still = !drag.moved, button = drag.button;
            endDrag();
            if (still && button === 2) { // double right-click = zoom away
                var now = performance.now();
                if (lastRight && now - lastRight.t < 400 && Math.hypot(at.x - lastRight.x, at.y - lastRight.y) < 8) { addZoom(-1.1, at.x, at.y); lastRight = null; }
                else { lastRight = { t: now, x: at.x, y: at.y }; }
            }
        };
        box.addEventListener('pointerup', up);
        box.addEventListener('pointercancel', up);
        box.addEventListener('pointerleave', function () { cursor = null; if (ready) { statusSoon(); } });
        box.addEventListener('dblclick', function (e) { if (ready && e.button === 0) { var at = place(e); addZoom(1.1, at.x, at.y); } });
        box.addEventListener('wheel', function (e) {
            e.preventDefault();
            if (!ready) { return; }
            var at = place(e), d = e.deltaY || e.deltaX;
            d *= e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 300 : 1;
            d = clamp(d, -300, 300);
            if (e.shiftKey) { var m = middle(); stopAll(); orbit(0, d * 0.0012, pivotAt(m.x, m.y)); apply(); return; }
            addZoom(-d * (e.ctrlKey ? 0.01 : 0.003) * (e.altKey ? 0.3 : 1), at.x, at.y);
        }, { passive: false });

        var showing = function () { return win.classList.contains('Open_Earth_Open') && win.querySelector('.Open_Earth_Tab_World').classList.contains('Open_Earth_Tab_Active'); };
        // keys work whenever the World tab is showing, but not while typing in the search bar
        document.addEventListener('keydown', function (e) {
            if (!ready || !showing()) { return; }
            var tag = e.target && e.target.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA') { return; }
            if (e.key === 'Escape' && !help.hidden) { help.hidden = true; e.stopPropagation(); e.preventDefault(); return; }
            var key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
            if (e.ctrlKey || e.metaKey) {
                if (key === 'i') { locate(); } else if (key === 'x') { goToSpace(); } else { return; }
                e.preventDefault(); return;
            }
            var held = { ArrowLeft: 1, ArrowRight: 1, ArrowUp: 1, ArrowDown: 1, PageUp: 1, PageDown: 1, '+': 1, '=': 1, '-': 1, '_': 1 };
            if (held[key]) {
                if (!e.repeat) {
                    throwing = null; turnTo = null; if (flying) { stopAll(); }
                    keys[key === '=' ? '+' : key === '_' ? '-' : key] = true;
                }
                keys.shift = e.shiftKey; keys.slow = e.altKey;
            }
            else if (key === 'n') { turnSmoothly(0, null); }
            else if (key === 'u') { turnSmoothly(null, -PI / 2); }
            else if (key === 'r') { turnSmoothly(0, -PI / 2); }
            else if (key === 'o') { flat3d(); }
            else if (key === ' ') { stopAll(); }
            else if (key === '/') { searchInput.focus(); searchInput.select(); }
            else if (key === '?') { help.hidden = !help.hidden; }
            else { return; }
            e.preventDefault();
        }, true);
        document.addEventListener('keyup', function (e) {
            if (e.key === 'Shift') { keys.shift = false; return; }
            if (e.key === 'Alt') { keys.slow = false; return; }
            delete keys[e.key === '=' ? '+' : e.key === '_' ? '-' : e.key];
        });
        window.addEventListener('blur', function () { keys = {}; });
    };

    var ease = function (from, to, dt, speed) { var v = from + (to - from) * (1 - Math.exp(-dt * speed)); return Math.abs(v) < 1e-4 && !to ? 0 : v; };
    var lastTick = 0;
    var step = function (dt) {
        var changed = false;
        if (flying) { readCamera(); viewChanged(); return; }

        // held keys speed up and slow down smoothly
        var on = function (k) { return keys[k] ? 1 : 0; }, slow = keys.slow ? 0.25 : 1, shift = keys.shift;
        var ax = (on('ArrowRight') - on('ArrowLeft')) * slow, ay = (on('ArrowUp') - on('ArrowDown')) * slow, pg = (on('PageUp') - on('PageDown')) * slow;
        keyX = ease(keyX, shift ? 0 : ax, dt, 7); keyY = ease(keyY, shift ? 0 : ay, dt, 7);
        keyTurn = ease(keyTurn, shift ? ax : 0, dt, 7); keyTilt = ease(keyTilt, shift ? -ay : 0, dt, 7); // Shift + Down = towards the horizon
        keyZoom = ease(keyZoom, (on('+') - on('-')) * slow + (shift ? 0 : pg), dt, 7);
        keyRise = ease(keyRise, shift ? pg : 0, dt, 7);
        var m = middle();
        if (keyX || keyY) {
            var ground = surfaceHeight(pose.lon, pose.lat) || 0, size = pixelSize(Math.max(25, pose.h - ground) * Math.min(3, 1 / Math.max(0.33, Math.sin(-pose.pitch))));
            var speed = Math.min(size * box.clientHeight * 0.75, 4e6) * dt;
            stroll(keyX * speed, keyY * speed); changed = true;
        }
        if (keyTurn || keyTilt) {
            keys.T = keys.T || pivotAt(m.x, m.y);
            orbit(keyTurn * 1.1 * dt, keyTilt * 0.8 * dt, keys.T); changed = true;
        } else { keys.T = null; }
        if (keyZoom) {
            keys.Z = keys.Z || pivotOrSpace(m.x, m.y);
            dolly(Math.exp(-keyZoom * 1.5 * dt), keys.Z, m.x, m.y); changed = true;
        } else { keys.Z = null; }
        if (keyRise) { pose.h = Math.max(pose.h, 5) * Math.exp(keyRise * 1.2 * dt); changed = true; }

        if (zoomLeft) {
            var part = zoomLeft * (1 - Math.exp(-dt * 9));
            if (Math.abs(zoomLeft) < 0.002) { part = zoomLeft; }
            zoomLeft -= part;
            if (!dolly(Math.exp(-part), zoomSpot.T, zoomSpot.x, zoomSpot.y)) { zoomLeft = 0; }
            changed = true;
        }
        if (throwing) {
            var ms = dt * 1000;
            pose.lon += throwing.lon * ms; pose.lat += throwing.lat * ms;
            var fade = Math.exp(-dt * (pose.h > 2e6 ? 1.2 : 3.2));
            throwing.lon *= fade; throwing.lat *= fade;
            if (Math.hypot(throwing.lon, throwing.lat) * R * 16 < pixelSize(Math.max(20, pose.h)) * 0.15) { throwing = null; }
            changed = true;
        }
        if (turnTo) {
            turnTo.t = Math.min(1, turnTo.t + dt * 1000 / turnTo.ms);
            var s = turnTo.t * turnTo.t * (3 - 2 * turnTo.t);
            orbit(C.Math.negativePiToPi(turnTo.h0 + turnTo.dh * s - pose.heading), turnTo.p0 + turnTo.dp * s - pose.pitch, turnTo.T);
            if (turnTo.t === 1) { pose.heading = turnTo.heading; pose.pitch = turnTo.pitch; turnTo = null; }
            changed = true;
        }
        if (changed) { apply(); }
    };
    // on slower graphics cards the picture gets a little coarser while the Earth moves, and sharp again when it stops
    var SIZES = [1, 0.8, 0.62], sizeStep = 0, slowness = 16, frames = 0;
    var keepSmooth = function (now, ms) {
        var moving = now - movedAt < 350;
        if (moving && ms < 250) {
            slowness += (ms - slowness) * 0.12; frames++;
            if (frames > 12 && slowness > 30 && sizeStep < 2) { sizeStep++; frames = 0; slowness = 22; }
            else if (frames > 240 && slowness < 17.5 && sizeStep > 0) { sizeStep--; frames = 0; }
        }
        var size = moving ? SIZES[sizeStep] : 1;
        if (widget.resolutionScale !== size) { widget.resolutionScale = size; scene.msaaSamples = size < 1 ? 1 : 2; scene.requestRender(); }
    };
    var tick = function (now) {
        if (!box.clientWidth || !box.clientHeight) { lastTick = 0; return; } // the window was closed: stop until it is shown again
        requestAnimationFrame(tick);
        keepSmooth(now, now - lastTick);
        var dt = Math.min(0.05, (now - lastTick) / 1000);
        lastTick = now;
        step(dt);
        work(now);
    };
    var run = function () { if (ready && !lastTick) { lastTick = performance.now(); requestAnimationFrame(tick); } };

    // ---- read-out, compass, 2D / 3D button ----
    var movedAt = 0, statusAt = 0, statusWanted = false;
    var viewChanged = function () { movedAt = performance.now(); statusWanted = true; };
    var statusSoon = function () { statusWanted = true; };
    var degrees = function (v, a, b) { return Math.abs(v / RAD).toFixed(4) + '\u00b0 ' + (v >= 0 ? a : b); };
    var metres = function (m) {
        return Math.abs(m) >= 10000 ? Math.round(m / 1000).toLocaleString('en-US') + ' km' : Math.round(m).toLocaleString('en-US') + ' m';
    };
    var updateStatus = function () {
        statusWanted = false;
        var at = { longitude: pose.lon, latitude: pose.lat }, elevation;
        if (cursor && !drag) {
            var hit = photoreal ? pick(cursor.x, cursor.y) : scene.globe.pick(camera.getPickRay(new C.Cartesian2(cursor.x, cursor.y)), scene);
            if (hit) { at = C.Cartographic.fromCartesian(hit); elevation = at.height; }
        }
        statusText.textContent = degrees(at.latitude, 'N', 'S') + '  ' + degrees(at.longitude, 'E', 'W') +
            (elevation !== undefined && pose.h < 2e6 ? '  \u00b7  Elevation: ' + metres(elevation) : '') + '  \u00b7  Camera: ' + metres(pose.h);
        compassNeedle.style.transform = 'rotate(' + (-pose.heading / RAD) + 'deg)';
        tiltButton.textContent = pose.pitch > -80 * RAD ? '2D' : '3D';
    };

    // =====================================================================
    //  BUILDINGS AND TREES  (open data; switched off when Google's 3D is on)
    // =====================================================================
    var VS = [
        'in vec3 position; in vec3 normal; in vec2 st; in vec4 info;',
        'out vec2 v_st; out vec4 v_info; out vec3 v_ec; out vec3 v_n; out vec3 v_p; flat out vec3 v_up;',
        'void main() {',
        '    v_st = st; v_info = info; v_p = position; v_n = normal;',
        '    v_ec = (czm_modelView * vec4(position, 1.0)).xyz;',
        '    v_up = czm_normal * vec3(0.0, 0.0, 1.0);',
        '    gl_Position = czm_modelViewProjection * vec4(position, 1.0);',
        '}'
    ].join('\n');
    // info = wall length, wall height, style + seed, colour.  styles: 0 roof, 1 house, 2 brick / stone, 3 office, 4 warehouse, 5 leaves, 6 bark, 7 plain
    var FS = [
        'uniform sampler2D u_photo; uniform float u_hasPhoto;',
        'in vec2 v_st; in vec4 v_info; in vec3 v_ec; in vec3 v_n; in vec3 v_p; flat in vec3 v_up;',
        'float rnd(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }',
        'float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);',
        '    return mix(mix(rnd(i), rnd(i + vec2(1, 0)), f.x), mix(rnd(i + vec2(0, 1)), rnd(i + vec2(1, 1)), f.x), f.y); }',
        // soft-edged bar between a and b; when it gets smaller than a pixel it blends to its average, so far walls do not flicker
        'float bar(float x, float a, float b, float w) { w = max(w, 0.0001);',
        '    float s = clamp((x - a) / w + 0.5, 0.0, 1.0) * clamp((b - x) / w + 0.5, 0.0, 1.0); return mix(s, b - a, clamp(w * 2.0 - 0.6, 0.0, 1.0)); }',
        'void main() {',
        '    float style = floor(v_info.z + 0.001), seed = fract(v_info.z);',
        '    float c = v_info.w; vec3 base = vec3(floor(c / 65536.0), floor(mod(c, 65536.0) / 256.0), mod(c, 256.0)) / 255.0;',
        '    vec3 n = normalize(v_n);',
        '    float sun = max(0.0, dot(n, normalize(vec3(-0.35, -0.75, 0.75))));',
        '    float light = 0.60 + 0.46 * sun;',
        '    vec3 col = base;',
        '    if (style < 0.5) {',
        '        vec2 uv = (v_st + 0.25) / 1.5;',
        '        vec3 photo = texture(u_photo, clamp(uv, 0.002, 0.998)).rgb;',
        '        col = mix(base, photo * 1.06, u_hasPhoto);',
        '        light = 0.80 + 0.25 * sun;',
        '    } else if (style > 4.5 && style < 5.5) {',
        '        float leaf = noise(v_p.xy * 2.3 + v_p.z * 1.7) * 0.6 + noise(v_p.yz * 5.1 + v_p.x * 3.0) * 0.4;',
        '        col = base * (0.62 + 0.75 * leaf); light = 0.55 + 0.55 * sun;',
        '    } else if (style < 4.5) {',
        '        float u = v_st.x, v = v_st.y, len = v_info.x, H = v_info.y, wu = fwidth(u), wv = fwidth(v);',
        '        float floorH = style > 3.5 ? 6.0 : style > 2.5 ? 3.7 : 3.1;',
        '        float floors = max(1.0, floor(H / floorH + 0.35)), fh = H / floors;',
        '        float gap = style < 1.5 ? 3.0 : style < 2.5 ? mix(2.3, 3.3, seed) : style < 3.5 ? mix(1.5, 3.2, seed) : 7.5;',
        '        float bays = floor(len / gap), cw = len / max(1.0, bays);',
        '        float level = floor(v / fh), bay = floor(u / cw), cx = fract(u / cw), cy = fract(v / fh);',
        '        float ax = wu / cw, ay = wv / fh;',
        // far away a window is smaller than a pixel: use the average colour and skip the detail
        '        if (max(ax, ay) > 1.1) {',
        '            float share = bays < 0.5 ? 0.0 : style > 3.5 ? 0.04 : style > 2.5 && seed > 0.45 ? 0.72 : style < 1.5 ? 0.13 : 0.26;',
        '            col = mix(col * 0.97, vec3(0.30, 0.36, 0.43) / light, share);',
        '        } else {',
// wall surface: brick courses, siding or panels, plus weather stains
        '        float near = 1.0 - smoothstep(0.03, 0.12, max(wu, wv));',
        '        if (style < 1.5 && seed > 0.25) { col *= 1.0 - 0.10 * near * smoothstep(0.75, 1.0, fract(v / 0.2)); }',
        '        else if (style < 2.5) { float row = floor(v / 0.09); vec2 bk = vec2(fract(u / 0.24 + 0.5 * mod(row, 2.0)), fract(v / 0.09));',
        '            col *= mix(1.0, 0.88 + 0.22 * rnd(vec2(floor(u / 0.24 + 0.5 * mod(row, 2.0)), row)), near);',
        '            col = mix(col, vec3(0.72, 0.69, 0.64), 0.45 * near * max(step(0.93, bk.x), step(0.82, bk.y))); }',
        '        else if (style > 3.5) { col *= 1.0 - 0.10 * bar(fract(u / 1.2), 0.46, 0.54, wu / 1.2); }',
        '        col *= 0.92 + 0.14 * noise(vec2(u * 0.35 + seed * 40.0, v * 0.22));',
        '        col *= 0.80 + 0.20 * smoothstep(-0.5, 2.5, v);',
        // glass reflects the sky
        '        vec3 nec = normalize(czm_normal * n), r = reflect(normalize(v_ec), nec);',
        '        float skyward = dot(r, normalize(v_up)), facing = abs(dot(normalize(v_ec), nec));',
        '        vec3 sky = mix(vec3(0.46, 0.50, 0.53), vec3(0.50, 0.66, 0.84), smoothstep(-0.1, 0.7, skyward));',
        '        float pane = rnd(vec2(bay + seed * 91.0, level + floor(len * 10.0)));',
        '        vec3 glass = mix(vec3(0.10, 0.13, 0.17) + 0.09 * pane, sky, mix(0.62, 0.22, facing));',
        '        if (bays > 0.5 && v > 0.0 && v < H) {',
        '            float win = 0.0, rim = 0.0;',
        '            bool street = level < 0.5 && style > 1.5 && style < 3.5 && len > 6.0;',
        '            if (style > 3.5) { win = bar(cx, 0.25, 0.75, ax) * bar(cy, 0.62, 0.80, ay) * step(0.35, rnd(vec2(bay, seed * 77.0)));',
        '                float door = bar(cx, 0.22, 0.78, ax) * step(v, 3.6) * step(0.72, rnd(vec2(bay, seed * 31.0)));',
        '                col = mix(col, vec3(0.50, 0.52, 0.54) * (0.9 + 0.1 * step(0.5, fract(v / 0.6))), door); win *= 1.0 - door; }',
        '            else if (street) { win = bar(cx, 0.08, 0.92, ax) * bar(cy, 0.16, 0.74, ay); rim = bar(cx, 0.04, 0.96, ax) * bar(cy, 0.12, 0.90, ay) - win;',
        '                col = mix(col, vec3(0.24, 0.23, 0.23) + 0.35 * vec3(rnd(vec2(seed, 1.0)), rnd(vec2(seed, 2.0)), rnd(vec2(seed, 3.0))) * step(0.76, cy), max(0.0, rim) * 0.85); rim = 0.0; }',
        '            else if (style > 2.5 && seed > 0.45) { win = bar(cx, 0.03, 0.97, ax) * bar(cy, 0.06, 0.90, ay); col = mix(col, vec3(0.42, 0.45, 0.48), 0.5); }',
        '            else { float a = style < 1.5 ? 0.33 : 0.27, hi = style < 1.5 ? 0.76 : 0.80, lo = 0.30;',
        '                float skipIt = style < 1.5 ? step(0.16, rnd(vec2(bay, level + seed * 53.0))) : 1.0;',
        '                win = bar(cx, a, 1.0 - a, ax) * bar(cy, lo, hi, ay) * skipIt;',
        '                rim = (bar(cx, a - 0.035, 1.035 - a, ax) * bar(cy, lo - 0.05, hi + 0.035, ay)) * skipIt - win;',
        '                win *= 1.0 - 0.75 * bar(cy, (lo + hi) * 0.5 - 0.012, (lo + hi) * 0.5 + 0.012, ay) * (1.0 - smoothstep(0.02, 0.08, ay)); }',
        '            col = mix(col, vec3(0.86, 0.85, 0.82), clamp(rim, 0.0, 1.0) * 0.8);',
        '            col = mix(col, glass / light, clamp(win, 0.0, 1.0));',
        '        }',
        '        if (style > 1.5 && style < 3.5 && v > H - 0.5) { col = mix(col, vec3(0.80, 0.77, 0.71), 0.55); }',
        '        }',
        '    }',
        '    col *= light;',
        '    float d = length(v_ec); col = mix(col, vec3(0.70, 0.78, 0.87), 0.35 * smoothstep(2500.0, 9000.0, d));',
        '    out_FragColor = vec4(col, 1.0);',
        '}'
    ].join('\n');

    var shader = null, renderState = null, blankTexture = null;
    var SPOTS = { position: 0, normal: 1, st: 2, info: 3 };

    // one block of buildings (or trees) on the graphics card
    var Block = function (mesh, matrix) {
        this.mesh = mesh; this.matrix = matrix; this.command = null; this.photo = null; this.pendingPhoto = null; this.show = true;
        this.sphere = C.BoundingSphere.transform(new C.BoundingSphere(new C.Cartesian3(0, 0, (mesh.low + mesh.high) / 2), 420 + (mesh.high - mesh.low) / 2), matrix);
    };
    Block.prototype.update = function (frameState) {
        var context = frameState.context, me = this;
        if (!shader) {
            shader = C.ShaderProgram.fromCache({ context: context, vertexShaderSource: VS, fragmentShaderSource: FS, attributeLocations: SPOTS });
            renderState = C.RenderState.fromCache({ depthTest: { enabled: true }, depthMask: true, cull: { enabled: false } });
            blankTexture = new C.Texture({ context: context, source: { width: 1, height: 1, arrayBufferView: new Uint8Array([200, 200, 200, 255]) } });
        }
        if (this.pendingPhoto) {
            var old = this.photo;
            this.photo = new C.Texture({
                context: context, source: this.pendingPhoto,
                sampler: new C.Sampler({ minificationFilter: C.TextureMinificationFilter.LINEAR_MIPMAP_LINEAR, magnificationFilter: C.TextureMagnificationFilter.LINEAR, maximumAnisotropy: 4 })
            });
            this.photo.generateMipmap();
            this.pendingPhoto = null;
            if (old) { old.destroy(); }
        }
        if (!this.command) {
            var float = C.ComponentDatatype.FLOAT, vb = C.Buffer.createVertexBuffer({ context: context, typedArray: this.mesh.v, usage: C.BufferUsage.STATIC_DRAW });
            var part = function (index, size, offset) { return { index: index, vertexBuffer: vb, componentsPerAttribute: size, componentDatatype: float, offsetInBytes: offset * 4, strideInBytes: 48 }; };
            var ib = C.Buffer.createIndexBuffer({ context: context, typedArray: this.mesh.i, usage: C.BufferUsage.STATIC_DRAW, indexDatatype: C.IndexDatatype.UNSIGNED_INT });
            this.va = new C.VertexArray({ context: context, attributes: [part(0, 3, 0), part(1, 3, 3), part(2, 2, 6), part(3, 4, 8)], indexBuffer: ib });
            this.command = new C.DrawCommand({
                owner: this, primitiveType: C.PrimitiveType.TRIANGLES, vertexArray: this.va, shaderProgram: shader, renderState: renderState,
                modelMatrix: this.matrix, boundingVolume: this.sphere, pass: C.Pass.OPAQUE,
                uniformMap: { u_photo: function () { return me.photo || blankTexture; }, u_hasPhoto: function () { return me.photo ? 1 : 0; } }
            });
            this.mesh = null;
        }
        if (this.show && frameState.passes.render) { frameState.commandList.push(this.command); }
    };
    Block.prototype.isDestroyed = function () { return false; };
    Block.prototype.destroy = function () {
        if (this.va) { this.va.destroy(); }
        if (this.photo) { this.photo.destroy(); }
        return C.destroyObject(this);
    };

    // all blocks together, drawn nearest first so walls hidden behind others cost nothing
    var City = function () { this.blocks = []; };
    City.prototype.add = function (block) { this.blocks.push(block); return block; };
    City.prototype.remove = function (block) { var i = this.blocks.indexOf(block); if (i >= 0) { this.blocks.splice(i, 1); block.destroy(); } };
    City.prototype.update = function (frameState) {
        var eye = frameState.camera.positionWC, i;
        for (i = 0; i < this.blocks.length; i++) { this.blocks[i].away = C.Cartesian3.distanceSquared(this.blocks[i].sphere.center, eye); }
        this.blocks.sort(function (a, b) { return a.away - b.away; });
        for (i = 0; i < this.blocks.length; i++) { this.blocks[i].update(frameState); }
    };
    City.prototype.isDestroyed = function () { return false; };
    City.prototype.destroy = function () { return C.destroyObject(this); };
    var city = null;

    // collects triangles
    var Mesh = function () { this.v = []; this.i = []; this.n = 0; this.low = 1e9; this.high = -1e9; };
    Mesh.prototype.point = function (x, y, z, nx, ny, nz, s, t, a, b, c, d) {
        this.v.push(x, y, z, nx, ny, nz, s, t, a, b, c, d);
        if (z < this.low) { this.low = z; } if (z > this.high) { this.high = z; }
        return this.n++;
    };
    Mesh.prototype.done = function () { return this.n ? { v: new Float32Array(this.v), i: new Uint32Array(this.i), low: this.low, high: this.high } : null; };

    var rgb = function (hex) { return parseInt(hex, 16); };
    var HOUSE = ['e9e6df', 'ddd6c6', 'cfd2d1', 'b9c3c8', 'd8c9ab', 'c2c8b4', 'f1efe9', 'a9b4bb', 'cbb99a', '8a6053', '946a5a', '7f584c'].map(rgb);
    var BRICK = ['82584c', '8d6354', '735047', '99735f', 'a48a72', 'b8ab96', 'b3aa9c', 'c3bbac', '93877a', '9f9383'].map(rgb);
    var OFFICE = ['b9bcbd', 'a7adb1', 'cbc6bb', '8f989e', 'd5d1c7', 'a39e96'].map(rgb);
    var STORE = ['c9c8c3', 'b4b8b9', 'd9d5ca', 'a8a59c', 'bcc4c9', 'cdbfa8'].map(rgb);
    var LEAF = ['3f6a34', '4a783a', '567f3f', '3a612f', '61853f'].map(rgb), PINE = ['27482f', '2f5536', '234028'].map(rgb);

    var area = function (ring) {
        var a = 0;
        for (var i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) { a += ring[j] * ring[i + 1] - ring[i] * ring[j + 1]; }
        return a / 2;
    };
    // drop corners that are not really corners (metres)
    var tidy = function (r) {
        if (r.length > 4 && r[0] === r[r.length - 2] && r[1] === r[r.length - 1]) { r = r.slice(0, -2); }
        var changed = true;
        while (changed && r.length > 8) {
            changed = false;
            for (var i = 0; i < r.length && r.length > 8; i += 2) {
                var n = r.length, p = (i + n - 2) % n, q = (i + 2) % n;
                var ax = r[i] - r[p], ay = r[i + 1] - r[p + 1], bx = r[q] - r[i], by = r[q + 1] - r[i + 1], la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
                if (la < 0.6 || Math.abs(ax * by - ay * bx) < 0.12 * la * lb) { r.splice(i, 2); changed = true; i -= 2; }
            }
        }
        return r;
    };

    var addBuilding = function (m, b, half) {
        var outer = b.rings[0], A = Math.abs(area(outer)), h = b.h, s = b.seed, corners = outer.length / 2;
        var house = A < 420 && h < 11, shed = A < 48, gable = corners === 4 && house && A > 18 && !b.part;
        var style = shed ? 7 : house ? 1 : b.store || (A > 2200 && h < 13) ? 4 : h > 32 || (h > 20 && s > 0.5) ? 3 : 2;
        var set = style === 7 || style === 1 ? HOUSE : style === 4 ? STORE : style === 3 ? OFFICE : BRICK;
        var color = b.color || set[(s * set.length) | 0], look = style + Math.min(0.98, s * 0.97 + 0.01);
        var base = b.ground + b.min, foot = b.min ? base : base - 12, top = base + h;
        var rise = 0;
        if (gable) {
            var e1 = Math.hypot(outer[2] - outer[0], outer[3] - outer[1]), e2 = Math.hypot(outer[4] - outer[2], outer[5] - outer[3]);
            rise = clamp(Math.min(e1, e2) * 0.32, 0.8, 3.6);
            h = Math.max(shed ? 2.3 : 2.8, h - rise * 0.5); top = base + h;
        }
        var parapet = !gable && A > 180 && !b.part ? 0.7 : 0, size = half * 2;
        var roofPoint = function (x, y, z, nx, ny, nz) { return m.point(x, y, z, nx, ny, nz, x / size + 0.5, y / size + 0.5, 0, 0, 0.5, 0x9a958c); };

        b.rings.forEach(function (ring, index) {
            var ccw = area(ring) > 0 ? 1 : -1; if (index) { ccw = -ccw; }
            for (var i = 0, n = ring.length; i < n; i += 2) {
                var j = (i + 2) % n, x0 = ring[i], y0 = ring[i + 1], x1 = ring[j], y1 = ring[j + 1], len = Math.hypot(x1 - x0, y1 - y0);
                if (len < 0.05) { continue; }
                var nx = (y1 - y0) / len * ccw, ny = -(x1 - x0) / len * ccw;
                var a = m.point(x0, y0, foot, nx, ny, 0, 0, foot - base, len, h, look, color), c = m.point(x1, y1, foot, nx, ny, 0, len, foot - base, len, h, look, color);
                var d = m.point(x1, y1, top, nx, ny, 0, len, h, len, h, look, color), e = m.point(x0, y0, top, nx, ny, 0, 0, h, len, h, look, color);
                m.i.push(a, c, d, a, d, e);
            }
        });
        if (gable) {
            var p = outer, k = e1 >= e2 ? 0 : 2, at = function (q) { q = ((q * 2 + k) % 8 + 8) % 8; return [p[q], p[q + 1]]; };
            var c0 = at(0), c1 = at(1), c2 = at(2), c3 = at(3); // ridge runs along c0-c1
            var r0 = [(c0[0] + c3[0]) / 2, (c0[1] + c3[1]) / 2], r1 = [(c1[0] + c2[0]) / 2, (c1[1] + c2[1]) / 2], zr = top + rise;
            var cx = (r0[0] + r1[0]) / 2, cy = (r0[1] + r1[1]) / 2;
            [[c3, c0, r0], [c1, c2, r1]].forEach(function (t) {
                var nx = t[2][0] - cx, ny = t[2][1] - cy, l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
                var plain = 7 + look % 1;
                m.i.push(m.point(t[0][0], t[0][1], top, nx, ny, 0, 0, h, 1, h, plain, color), m.point(t[1][0], t[1][1], top, nx, ny, 0, 1, h, 1, h, plain, color), m.point(t[2][0], t[2][1], zr, nx, ny, 0, 0.5, h + rise, 1, h, plain, color));
            });
            [[c0, c1, r1, r0], [c2, c3, r0, r1]].forEach(function (q) {
                var mx = (q[0][0] + q[1][0]) / 2 - cx, my = (q[0][1] + q[1][1]) / 2 - cy, run = Math.hypot(mx, my) || 1; mx /= run; my /= run;
                var l = Math.hypot(run, rise), nz = run / l, nh = rise / l, over = 0.4, drop = rise / run * over;
                var lx = r1[0] - r0[0], ly = r1[1] - r0[1], ll = Math.hypot(lx, ly) || 1; lx = lx / ll * 0.3; ly = ly / ll * 0.3;
                var out = function (c, z, low) { var side = (c[0] - cx) * lx + (c[1] - cy) * ly > 0 ? 1 : -1; return roofPoint(c[0] + lx * side + (low ? mx * over : 0), c[1] + ly * side + (low ? my * over : 0), z + 0.06 - (low ? drop : 0), mx * nh, my * nh, nz); };
                var a = out(q[0], top, true), b2 = out(q[1], top, true), c = out(q[2], zr, false), d = out(q[3], zr, false);
                m.i.push(a, b2, c, a, c, d);
            });
            return;
        }
        var flat = [], holes = [];
        b.rings.forEach(function (ring, index) {
            if (index) { holes.push(flat.length); }
            for (var i = 0; i < ring.length; i += 2) { flat.push(new C.Cartesian2(ring[i], ring[i + 1])); }
        });
        var tri = C.PolygonPipeline.triangulate(flat, holes), start = m.n;
        flat.forEach(function (q) { roofPoint(q.x, q.y, top - parapet, 0, 0, 1); });
        for (var t = 0; t < tri.length; t++) { m.i.push(start + tri[t]); }
    };

    // a 12-corner ball, squashed and wobbled into a tree crown
    var BALL = (function () {
        var g = (1 + Math.sqrt(5)) / 2, l = Math.hypot(1, g), v = [[-1, g, 0], [1, g, 0], [-1, -g, 0], [1, -g, 0], [0, -1, g], [0, 1, g], [0, -1, -g], [0, 1, -g], [g, 0, -1], [g, 0, 1], [-g, 0, -1], [-g, 0, 1]];
        return { v: v.map(function (p) { return [p[0] / l, p[1] / l, p[2] / l]; }), i: [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1] };
    })();
    var addTree = function (m, x, y, z, seed) {
        var r1 = hash(seed, 11), r2 = hash(seed, 23), r3 = hash(seed, 37), start, i;
        if (r3 < 0.28) { // conifer: two cones
            var ph = 9 + 10 * r1, pr = 2 + 1.3 * r2, pc = PINE[(r1 * 3) | 0];
            [[0.08, 0.68, 1], [0.42, 1, 0.66]].forEach(function (t) {
                start = m.n;
                for (i = 0; i < 6; i++) { var a = i / 6 * 2 * PI + r2 * 3; m.point(x + Math.cos(a) * pr * t[2], y + Math.sin(a) * pr * t[2], z + ph * t[0], Math.cos(a) * 0.9, Math.sin(a) * 0.9, 0.35, 0, 0, 0, 0, 5.5, pc); }
                var tip = m.point(x, y, z + ph * t[1], 0, 0, 1, 0, 0, 0, 0, 5.5, pc);
                for (i = 0; i < 6; i++) { m.i.push(start + i, start + (i + 1) % 6, tip); }
            });
            return;
        }
        var h = 7 + 8 * r1, r = 2.2 + 2.4 * r2, color = LEAF[(r2 * LEAF.length) | 0];
        start = m.n;
        for (i = 0; i < 3; i++) { var b = i / 3 * 2 * PI, c = Math.cos(b), s = Math.sin(b); m.point(x + c * 0.25, y + s * 0.25, z - 1, c, s, 0, 0, 0, 0, 0, 6.5, 0x5b4a3a); m.point(x + c * 0.18, y + s * 0.18, z + h * 0.5, c, s, 0, 0, 0, 0, 0, 6.5, 0x5b4a3a); }
        for (i = 0; i < 3; i++) { var p = start + i * 2, q = start + (i + 1) % 3 * 2; m.i.push(p, q, q + 1, p, q + 1, p + 1); }
        start = m.n;
        BALL.v.forEach(function (v, k) { var w = 0.82 + 0.36 * hash(seed + k, 5); m.point(x + v[0] * r * w, y + v[1] * r * w, z + h * 0.62 + v[2] * h * 0.38 * w, v[0], v[1], v[2], 0, 0, 0, 0, 5.5, color); });
        BALL.i.forEach(function (k) { m.i.push(start + k); });
    };

    // ---- city tiles (about 2 km wide) are cut into 16 cells, and each cell is drawn on its own ----
    var tiles = new Map(), cells = new Map(), buildQueue = [];
    var polygons = function (feature) { // splits a feature into outer ring + holes
        var out = [], sign = 0;
        feature.lines.forEach(function (ring) {
            if (ring.length < 6) { return; }
            var a = area(ring);
            if (!sign) { sign = a > 0 ? 1 : -1; }
            if (a * sign > 0) { out.push([ring]); } else if (out.length) { out[out.length - 1].push(ring); }
        });
        return out;
    };
    var sortTile = function (x, y, data, grid, osm) {
        var tile = { cells: {}, grid: grid, woods: [], parks: [], blocked: [] }, hasParts = {};
        var part = data.building_part;
        if (part) { part.features.forEach(function (f) { if (f.props.height) { hasParts[f.props.building_id] = true; } }); }
        var add = function (layer, isPart) {
            if (!layer) { return; }
            var k = 1 / layer.extent;
            layer.features.forEach(function (f) {
                var p = f.props;
                if (f.type !== 3 || p.is_underground || (isPart && !p.height) || (!isPart && hasParts[p.id]) || p.hide_3d) { return; }
                polygons(f).forEach(function (rings) {
                    var sx = 0, sy = 0, r = rings[0], n = r.length / 2;
                    for (var i = 0; i < r.length; i += 2) { sx += r[i]; sy += r[i + 1]; }
                    sx = sx / n * k; sy = sy / n * k;
                    if (sx < 0 || sy < 0 || sx >= 1 || sy >= 1) { return; } // belongs to the next tile
                    var key = ((sx * 4) | 0) + ',' + ((sy * 4) | 0);
                    (tile.cells[key] = tile.cells[key] || []).push({ rings: rings, k: k, x: sx, y: sy, p: p, part: isPart });
                });
            });
        };
        add(data.building, false); add(part, true);
        var cover = osm.landcover;
        if (cover) {
            cover.features.forEach(function (f) {
                var wood = f.props['class'] === 'wood', park = /^(park|garden|cemetery|orchard)$/.test(f.props.subclass || '');
                if (wood || park) { (wood ? tile.woods : tile.parks).push({ lines: f.lines, k: 1 / cover.extent }); }
            });
        }
        if (osm.water) { osm.water.features.forEach(function (f) { tile.blocked.push({ lines: f.lines, k: 1 / osm.water.extent }); }); }
        tile.shapes = data.building ? { features: data.building.features, k: 1 / data.building.extent } : null;
        return tile;
    };
    var inside = function (x, y, shapes) {
        for (var s = 0; s < shapes.length; s++) {
            var hit = false, px = x / shapes[s].k, py = y / shapes[s].k, lines = shapes[s].lines;
            for (var l = 0; l < lines.length; l++) {
                var r = lines[l];
                for (var i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
                    if ((r[i + 1] > py) !== (r[j + 1] > py) && px < (r[j] - r[i]) * (py - r[i + 1]) / (r[j + 1] - r[i + 1]) + r[i]) { hit = !hit; }
                }
            }
            if (hit) { return true; }
        }
        return false;
    };
    var needTile = function (x, y) {
        var key = x + '/' + y, t = tiles.get(key);
        if (t) { t.used = performance.now(); return t.data; }
        t = { used: performance.now(), data: null };
        tiles.set(key, t);
        Promise.all([loadBuildings(x, y), loadHeights(14, x, y).catch(function () { return new Float32Array(65536); }), loadOsm(14, x, y).catch(function () { return {}; })]).then(function (got) {
            t.data = sortTile(x, y, got[0], got[1], got[2]);
            cityWanted = true;
        }).catch(function (error) { // try again in a moment
            console.warn('Open Earth: buildings', key, error);
            setTimeout(function () { tiles.delete(key); cityWanted = true; }, 3000);
        });
        return null;
    };

    var buildCell = function (cell) {
        var tile = cell.tile, x0 = cell.x / 4, y0 = cell.y / 4; // position inside the city tile, 0..1 (y goes south)
        var lon = xToLon(cell.X + 0.5, 16), lat = yToLat(cell.Y + 0.5, 16), half = EARTH * Math.cos(lat) / 65536 / 2;
        // the same stretch Cesium uses, so buildings line up with the photo
        var sl = Math.sin(lat), w = Math.sqrt(1 - 0.00669437999014 * sl * sl), east = R / w * Math.cos(lat) * 2 * PI / 65536, north = R * 0.99330562 / (w * w * w) * Math.cos(lat) * 2 * PI / 65536;
        var lx = function (u) { return (u - x0 - 0.125) * 4 * east; }, ly = function (v) { return -(v - y0 - 0.125) * 4 * north; };
        var matrix = C.Transforms.eastNorthUpToFixedFrame(C.Cartesian3.fromRadians(lon, lat, 0)), ground = function (u, v) { return readHeight(tile.grid, u * 256, v * 256); };
        var m = new Mesh(), list = tile.cells[cell.x + ',' + cell.y] || [];
        list.forEach(function (f, index) {
            var p = f.p, h = p.height || p.render_height || (p.num_floors || p.level || 0) * 3.3, min = p.min_height || p.render_min_height || 0;
            var rings = f.rings.map(function (r) {
                var out = [];
                for (var i = 0; i < r.length; i += 2) { out.push(lx(r[i] * f.k), ly(r[i + 1] * f.k)); }
                return tidy(out);
            }).filter(function (r) { return r.length >= 6; });
            if (!rings.length) { return; }
            var A = Math.abs(area(rings[0]));
            if (A < 6 || (!cell.full && A < 350 && h < 12)) { return; }
            if (!h) { h = A < 60 ? 3 : A < 400 ? 5.5 : 7; }
            // stand on the lowest corner so nothing floats on a slope
            var r0 = f.rings[0], g = 1e9;
            for (var i = 0; i < r0.length; i += 2) { g = Math.min(g, ground(r0[i] * f.k, r0[i + 1] * f.k)); }
            var hex = /^#[0-9a-f]{6}$/i.test(p.facade_color || '') ? rgb(p.facade_color.slice(1)) : 0;
            addBuilding(m, {
                rings: rings, h: Math.max(2.2, h - min), min: min, ground: g, seed: hash((cell.X + f.x * 1e5) | 0, (cell.Y + f.y * 1e5) | 0), color: hex, part: f.part,
                store: /industrial|warehouse|supermarket|retail|hangar|manufacture/.test((p['class'] || '') + (p.subtype || ''))
            }, east / 2);
        });
        var mesh = m.done();
        if (mesh) { cell.block = city.add(new Block(mesh, matrix)); }
        if (cell.trees) {
            var t = new Mesh(), count = 0, stepM = 13, n = Math.floor(half * 2 / stepM);
            var buildings = tile.shapes ? tile.shapes.features.map(function (f) { return { lines: f.lines, k: tile.shapes.k }; }) : [];
            if (tile.woods.length || tile.parks.length) {
                for (var gy = 0; gy < n; gy++) {
                    for (var gx = 0; gx < n && count < 700; gx++) {
                        var seed = Math.imul(cell.X * n + gx, 31) ^ (cell.Y * n + gy), u = x0 + (gx + hash(seed, 1)) / n / 4, v = y0 + (gy + hash(seed, 2)) / n / 4;
                        var wood = inside(u, v, tile.woods);
                        if (!wood && (hash(seed, 3) > 0.4 || !inside(u, v, tile.parks))) { continue; }
                        if (inside(u, v, tile.blocked) || (!wood && inside(u, v, buildings))) { continue; }
                        addTree(t, lx(u), ly(v), ground(u, v), seed); count++;
                    }
                }
            }
            mesh = t.done();
            if (mesh) { cell.wood = city.add(new Block(mesh, matrix)); }
        }
        cell.built = true;
        scene.requestRender();
    };
    var dropCell = function (key, cell) {
        cell.gone = true;
        if (cell.block) { city.remove(cell.block); }
        if (cell.wood) { city.remove(cell.wood); }
        cells.delete(key);
    };

    // satellite photo for the roofs of one cell: the cell plus a quarter around it
    var photosBusy = 0;
    var photoTile = function (z, x, y) {
        return fetch(fill(PHOTO_URL, z, x, y)).then(function (r) { if (!r.ok) { throw new Error('no photo'); } return r.blob(); }).then(function (b) { return createImageBitmap(b); });
    };
    var loadRoofs = function (cell, zoom) {
        photosBusy++;
        cell.photoZoom = zoom;
        var n = Math.pow(2, zoom - 16), size = zoom === 19 ? 2048 : zoom === 18 ? 1024 : 512, px = size / (n * 1.5), canvas = document.createElement('canvas'), jobs = [], missing = 0;
        canvas.width = canvas.height = size;
        var ctx = canvas.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        if (cell.canvas) { ctx.drawImage(cell.canvas, 0, 0, size, size); } else { ctx.fillStyle = '#a09b92'; ctx.fillRect(0, 0, size, size); }
        for (var y = Math.floor(-n / 4); y < n * 1.25; y++) {
            for (var x = Math.floor(-n / 4); x < n * 1.25; x++) {
                (function (x, y) {
                    jobs.push(photoTile(zoom, cell.X * n + x, cell.Y * n + y).then(function (image) {
                        ctx.drawImage(image, (x + n / 4) * px, (y + n / 4) * px, px + 0.5, px + 0.5); image.close();
                    }, function () { missing++; }));
                })(x, y);
            }
        }
        Promise.all(jobs).then(function () {
            photosBusy--;
            if (!cell.gone && cell.block && missing < jobs.length) { cell.block.pendingPhoto = canvas; cell.canvas = size <= 512 ? canvas : null; scene.requestRender(); }
            cityWanted = true;
        });
    };

    var cityWanted = false, cityAt = 0;
    var updateCity = function () {
        cityWanted = false;
        var ground = surfaceHeight(pose.lon, pose.lat) || 0, above = pose.h - ground;
        var near = above < 9000;
        cells.forEach(function (c) { if (c.block) { c.block.show = near; } if (c.wood) { c.wood.show = above < 3500; } });
        if (!near) { return; }
        // what matters is around the point being looked at, but never too far from the camera
        var ahead = clamp(above / Math.tan(Math.max(0.12, -pose.pitch)), 0, 1400 + above * 0.5);
        var here = { lon: pose.lon, lat: pose.lat };
        here.lat += ahead * Math.cos(pose.heading) / R; here.lon += ahead * Math.sin(pose.heading) / R / Math.cos(pose.lat);
        var size = EARTH * Math.cos(here.lat) / 65536, fx = lonToX(here.lon, 16), fy = latToY(here.lat, 16), cxm = lonToX(pose.lon, 16), cym = latToY(pose.lat, 16);
        var fullR = 1900, bigR = clamp(2400 + above * 0.4, 2400, 4200), reach = Math.ceil(bigR / size), want = [];
        for (var Y = Math.floor(fy) - reach; Y <= fy + reach; Y++) {
            for (var X = Math.floor(fx) - reach; X <= fx + reach; X++) {
                var d = Math.hypot(X + 0.5 - fx, Y + 0.5 - fy) * size, dc = Math.hypot(X + 0.5 - cxm, Y + 0.5 - cym) * size;
                if (d < bigR) { want.push({ X: X, Y: Y, d: Math.min(d, dc + 200), eye: Math.hypot(dc, above) }); }
            }
        }
        want.sort(function (a, b) { return a.d - b.d; });
        var keep = new Set();
        buildQueue = [];
        want.forEach(function (c) {
            var key = c.X + '/' + c.Y, cell = cells.get(key), full = c.d < fullR, trees = c.d < 1000;
            keep.add(key);
            var data = needTile(c.X >> 2, c.Y >> 2);
            if (!data) { return; }
            if (cell && cell.built && ((full && !cell.full) || (trees && !cell.trees))) { cell.better = { full: full, trees: trees }; buildQueue.push([key, cell]); }
            if (!cell) {
                cell = { X: c.X, Y: c.Y, x: c.X & 3, y: c.Y & 3, tile: data, full: full, trees: trees, built: false, photoZoom: 0 };
                cells.set(key, cell);
            }
            cell.eye = c.eye;
            if (!cell.built) { buildQueue.push([key, cell]); }
        });
        cells.forEach(function (cell, key) { if (!keep.has(key)) { cell.far = (cell.far || 0) + 1; if (cell.far > 3 || cells.size > 260) { dropCell(key, cell); } } else { cell.far = 0; } });
        if (tiles.size > 40) {
            Array.from(tiles.entries()).filter(function (t) { return t[1].data; }).sort(function (a, b) { return a[1].used - b[1].used; }).slice(0, tiles.size - 40).forEach(function (t) { tiles.delete(t[0]); });
        }
        // roof photos: sharper when closer
        var need = [];
        cells.forEach(function (cell) {
            if (!cell.block || cell.eye === undefined) { return; }
            var zoom = cell.eye < 450 ? 19 : cell.eye < 1500 ? 18 : 17;
            if (cell.photoZoom < 17) { need.push([cell, Math.min(zoom, 18)]); } else if (zoom > cell.photoZoom) { need.push([cell, zoom]); }
        });
        need.sort(function (a, b) { return (a[0].photoZoom ? 1e5 : 0) - (b[0].photoZoom ? 1e5 : 0) + a[0].eye - b[0].eye; });
        while (photosBusy < (scene.globe.tilesLoaded ? 8 : 3) && need.length) { loadRoofs.apply(null, need.shift()); }
    };
    var buildSome = function () {
        var start = performance.now();
        while (buildQueue.length && performance.now() - start < 7) {
            var next = buildQueue.shift(), cell = next[1];
            if (cell.gone) { continue; }
            if (cell.better) { // rebuild with houses and trees, keep the roof photo
                var old = cell.block, wood = cell.wood;
                cell.full = cell.full || cell.better.full; cell.trees = cell.trees || cell.better.trees; cell.better = null; cell.block = cell.wood = null;
                buildCell(cell);
                if (old && cell.block) { cell.block.photo = old.photo; cell.block.pendingPhoto = old.pendingPhoto; old.photo = null; } else { cell.photoZoom = 0; }
                if (old) { city.remove(old); }
                if (wood) { city.remove(wood); }
            } else if (!cell.built) { buildCell(cell); }
            if (!buildQueue.length) { cityWanted = true; }
        }
    };

    // =====================================================================
    //  NAMES AND BORDERS
    // =====================================================================
    var names = null, shown = new Map(), labelsAt = 0, labelsFor = -1, labelRun = 0;
    var signs = new Map();
    var sign = function (text, size, color) { // a name painted on a small canvas, twice the size it is shown at
        var key = text + size + color;
        if (signs.has(key)) { return signs.get(key); }
        var c = document.createElement('canvas'), g = c.getContext('2d'), font = '500 ' + size * 2 + 'px "Segoe UI", Arial, sans-serif', mid = size * 1.5 + 1;
        g.font = font; c.width = Math.ceil(g.measureText(text).width) + 12; c.height = size * 3;
        g.font = font; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = 5; g.strokeStyle = 'rgba(0,0,0,0.75)'; g.fillStyle = color;
        g.strokeText(text, 6, mid); g.fillText(text, 6, mid);
        if (signs.size > 600) { signs.clear(); }
        signs.set(key, c);
        return c;
    };
    var nameOf = function (p) { return p.name_en || p['name:en'] || p['name:latin'] || p.name; };
    var KINDS = { // class: from zoom, to zoom, text size, importance
        country: [1, 7, 15, 0], state: [4, 8, 12, 2], province: [4, 8, 12, 2], city: [3, 24, 15, 1], town: [8, 24, 13, 3], village: [11, 24, 12, 4], suburb: [12, 24, 12, 4], neighbourhood: [13, 24, 11, 5], quarter: [13, 24, 11, 5], hamlet: [13, 24, 11, 5]
    };
    var updateLabels = function () {
        var run = ++labelRun, m = middle(), target = pick(m.x, m.y) || pivotAt(m.x, m.y), range = C.Cartesian3.distance(target, camera.positionWC), lat = C.Cartographic.fromCartesian(target).latitude;
        var zoom = Math.log2(EARTH * Math.cos(lat) / (512 * pixelSize(Math.max(50, range)))), z = clamp(Math.floor(zoom), 0, 14), list = new Map();
        for (var i = 0; i <= 5; i++) {
            for (var j = 0; j <= 5; j++) {
                var hit = camera.pickEllipsoid(new C.Cartesian2(box.clientWidth * i / 5, box.clientHeight * j / 5));
                if (!hit || C.Cartesian3.distance(hit, camera.positionWC) > range * 6) { continue; }
                var g = C.Cartographic.fromCartesian(hit), x = Math.floor(lonToX(g.longitude, z)), y = Math.floor(latToY(g.latitude, z));
                list.set(x + '/' + y, [x, y]);
            }
        }
        Promise.all(Array.from(list.values()).map(function (t) { return loadOsm(z, t[0], t[1]).then(function (d) { return [t, d]; }, function (error) { console.warn('Open Earth: names', error); return null; }); })).then(function (got) {
            if (run !== labelRun || !ready) { return; }
            if (got.indexOf(null) >= 0) { setTimeout(function () { labelsFor = -1; }, 3000); }
            var found = [], cam = camera.positionWC, occluder = new C.EllipsoidalOccluder(C.Ellipsoid.WGS84, cam);
            var add = function (t, extent, x, y, o) {
                o.lon = xToLon(t[0] + x / extent, z); o.lat = yToLat(t[1] + y / extent, z);
                o.pos = C.Cartesian3.fromRadians(o.lon, o.lat, pose.h < 30000 ? (surfaceHeight(o.lon, o.lat) || 0) + 2 : 0);
                var away = C.Cartesian3.distance(o.pos, cam);
                if (!occluder.isPointVisible(o.pos) || away > range * (o.road ? 2.2 : 6)) { return; }
                if (pose.h > 1e6 && dot(o.pos, sub(cam, o.pos)) < 0.25 * length(o.pos) * away) { return; } // too close to the edge of the globe
                var s = scene.cartesianToCanvasCoordinates(o.pos);
                if (!s || s.x < 0 || s.y < 0 || s.x > box.clientWidth || s.y > box.clientHeight) { return; }
                o.x = s.x; o.y = s.y; found.push(o);
            };
            got.forEach(function (e) {
                if (!e) { return; }
                var t = e[0], d = e[1];
                if (d.place) {
                    d.place.features.forEach(function (f) {
                        var k = KINDS[f.props['class']], name = nameOf(f.props);
                        if (!k || !name || zoom < k[0] - 0.5 || zoom > k[1]) { return; }
                        add(t, d.place.extent, f.lines[0][0], f.lines[0][1], { text: name, size: k[2], rank: k[3] * 100 + (f.props.rank || 50), key: 'p' + name });
                    });
                }
                if (d.water_name && zoom < 8) {
                    d.water_name.features.forEach(function (f) {
                        var name = nameOf(f.props);
                        if (!name || !/ocean|sea/.test(f.props['class'])) { return; }
                        var l = f.lines[0], mid = (l.length >> 2) * 2;
                        add(t, d.water_name.extent, l[mid], l[mid + 1], { text: name, size: 12, rank: 150, key: 'w' + name, water: true });
                    });
                }
                if (d.transportation_name && z === 14 && zoom > 14.3) {
                    d.transportation_name.features.forEach(function (f) {
                        var name = nameOf(f.props);
                        if (!name || f.type !== 2) { return; }
                        var k = d.transportation_name.extent, major = /motorway|trunk|primary/.test(f.props['class']) ? 0 : /secondary|tertiary/.test(f.props['class']) ? 20 : 40;
                        f.lines.forEach(function (l) {
                            for (var i = 0; i + 3 < l.length; i += 2) {
                                var dx = l[i + 2] - l[i], dy = l[i + 3] - l[i + 1], len = Math.hypot(dx, dy);
                                if (len < 60) { continue; }
                                add(t, k, l[i] + dx / 2, l[i + 1] + dy / 2, { text: name, road: true, dx: dx / len, dy: dy / len, rank: 600 + major - Math.min(19, len / 60) });
                            }
                        });
                    });
                }
            });
            found.sort(function (a, b) { return a.rank - b.rank; });
            var taken = [], keep = new Set(), roads = {}, total = 0, roadCount = 0;
            found.forEach(function (o) {
                if (total >= 70 || (o.road && roadCount >= 28)) { return; }
                var w = (o.road ? o.text.length * 5.5 : o.text.length * o.size * 0.55) / 2 + 14, h = o.road ? 9 : o.size * 0.7 + 8;
                if (o.road) {
                    if ((roads[o.text] || []).some(function (p) { return Math.hypot(p.x - o.x, p.y - o.y) < 260; })) { return; }
                    // the name runs along the road, and always reads from left to right
                    var f = frame(o.lon, o.lat), along = mix(f.e, o.dx, f.n, -o.dy), across = dot(along, camera.rightWC), climb = Math.abs(dot(along, camera.upWC)), flip = across < 0;
                    if (flip) { along = mix(along, -1, along, 0); }
                    var slope = Math.atan2(climb, Math.abs(across)), hw = w;
                    o.axis = unit(along); w = hw * Math.cos(slope) + 8; h = hw * Math.sin(slope) + 9;
                    o.key = 'r' + o.text + Math.round(o.lon * 2e6) + ',' + Math.round(o.lat * 2e6) + flip;
                }
                if (taken.some(function (t) { return Math.abs(t.x - o.x) < t.w + w && Math.abs(t.y - o.y) < t.h + h; })) { return; }
                taken.push({ x: o.x, y: o.y, w: w, h: h }); total++;
                if (o.road) { roadCount++; (roads[o.text] = roads[o.text] || []).push(o); }
                keep.add(o.key);
                var have = shown.get(o.key);
                if (have) { have.item.position = o.pos; return; }
                var look = { position: o.pos, image: sign(o.text, o.road ? 11 : o.size, o.water ? '#bfe0ff' : '#ffffff'), scale: 0.5, disableDepthTestDistance: Infinity };
                if (o.road) { look.alignedAxis = o.axis; look.rotation = PI / 2; }
                var item = names.add(look);
                shown.set(o.key, { item: item });
            });
            shown.forEach(function (s, key) { if (!keep.has(key)) { names.remove(s.item); shown.delete(key); } });
            scene.requestRender();
        });
    };
    // names on the far side of the globe are hidden while it turns
    var hideBehind = function () {
        if (pose.h < 5e5 || !shown.size) { return; }
        var o = new C.EllipsoidalOccluder(C.Ellipsoid.WGS84, camera.positionWC);
        shown.forEach(function (s) { s.item.show = o.isPointVisible(s.item.position); });
    };

    // country and state borders, painted on clear tiles that lie over the photo
    var Borders = function () {
        this.tilingScheme = new C.WebMercatorTilingScheme(); this.rectangle = this.tilingScheme.rectangle;
        this.tileWidth = this.tileHeight = 256; this.minimumLevel = 0; this.maximumLevel = 16; this.hasAlphaChannel = true;
        this.errorEvent = new C.Event(); this.credit = undefined; this.proxy = undefined; this.tileDiscardPolicy = undefined;
    };
    Borders.prototype.getTileCredits = function () { return undefined; };
    Borders.prototype.pickFeatures = function () { return undefined; };
    Borders.prototype.requestImage = function (x, y, level) {
        var z = Math.min(level, 10), s = Math.pow(2, level - z), X = Math.floor(x / s), Y = Math.floor(y / s);
        return loadOsm(z, X, Y).then(function (d) {
            var c = document.createElement('canvas'); c.width = c.height = 256;
            if (!d.boundary) { return c; }
            var g = c.getContext('2d'), k = 256 * s / d.boundary.extent, ox = (x - X * s) * 256, oy = (y - Y * s) * 256;
            d.boundary.features.forEach(function (f) {
                var p = f.props;
                if (p.admin_level > 4 || p.maritime) { return; }
                g.beginPath();
                f.lines.forEach(function (l) { for (var i = 0; i < l.length; i += 2) { g[i ? 'lineTo' : 'moveTo'](l[i] * k - ox, l[i + 1] * k - oy); } });
                g.strokeStyle = p.admin_level <= 2 ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.4)'; g.lineWidth = (p.admin_level <= 2 ? 1.5 : 1) * (level < 3 ? 0.4 : 1); g.stroke();
            });
            return c;
        });
    };

    // ---- jobs done between frames ----
    var work = function (now) {
        if (statusWanted && now - statusAt > 60) { statusAt = now; updateStatus(); hideBehind(); }
        if (!photoreal) {
            if ((cityWanted || movedAt > cityAt) && now - cityAt > 350) { cityAt = now; updateCity(); }
            buildSome();
        }
        if (movedAt > labelsFor && now - labelsAt > (now - movedAt > 150 ? 200 : 900)) { labelsFor = movedAt; labelsAt = now; updateLabels(); }
    };

    // =====================================================================
    //  START
    // =====================================================================
    var loadLibrary = function () {
        if (window.Cesium) { return Promise.resolve(); }
        return new Promise(function (done, failed) {
            window.CESIUM_BASE_URL = CESIUM_URL;
            var css = document.createElement('link');
            css.rel = 'stylesheet'; css.href = CESIUM_URL + 'Widgets/CesiumWidget/CesiumWidget.css';
            document.head.appendChild(css);
            var js = document.createElement('script');
            js.src = CESIUM_URL + 'Cesium.js'; js.onload = done;
            js.onerror = function () { js.remove(); failed(new Error('engine')); };
            document.head.appendChild(js);
        });
    };
    var credit = function (html) { widget.creditDisplay.addStaticCredit(new C.Credit(html, true)); };
    var openData = function () { // free open data
        scene.globe.show = true;
        credits.classList.add('Open_Earth_Credits_Folded');
        credit('Imagery &copy; Esri, Maxar, Earthstar Geographics');
        credit('Elevation: Mapzen, AWS Terrain Tiles');
        credit('Buildings: Overture Maps Foundation, Microsoft, Google');
    };
    var startPhotoreal = function () { // Google's textured 3D tiles
        var go = GOOGLE_MAPS_KEY ? C.createGooglePhotorealistic3DTileset({ key: GOOGLE_MAPS_KEY, onlyUsingWithGoogleGeocoder: true }, { showCreditsOnScreen: true })
            : C.Cesium3DTileset.fromIonAssetId(2275207, { enableCollision: true, showCreditsOnScreen: true });
        return go.then(function (tileset) {
            photoreal = scene.primitives.add(tileset);
            scene.globe.show = false;
            credits.classList.remove('Open_Earth_Credits_Folded'); // Google's credits have to stay in view
            win.querySelector('.Open_Earth_Credits_Button').hidden = true;
        });
    };
    var startEarth = function () {
        C = window.Cesium;
        C.Ion.defaultAccessToken = CESIUM_ION_TOKEN || '';
        C.RequestScheduler.requestsByServer['server.arcgisonline.com:443'] = 18;
        widget = new C.CesiumWidget(box, {
            baseLayer: new C.ImageryLayer(new C.UrlTemplateImageryProvider({ url: PHOTO_URL, maximumLevel: 19 })),
            terrainProvider: new C.CustomHeightmapTerrainProvider({ width: GRID, height: GRID, tilingScheme: new C.GeographicTilingScheme(), callback: terrainTile }),
            creditContainer: credits, creditViewport: box, requestRenderMode: true, maximumRenderTimeChange: Infinity, scene3DOnly: true, msaaSamples: 2, showRenderLoopErrors: false
        });
        scene = widget.scene; camera = scene.camera;
        scene.screenSpaceCameraController.enableInputs = false;
        scene.screenSpaceCameraController.enableCollisionDetection = false;
        scene.globe.depthTestAgainstTerrain = true;
        scene.globe.baseColor = C.Color.fromCssColorString('#0b1a2c');
        scene.globe.tileCacheSize = 300;
        camera.frustum.near = 0.5;
        widget.canvas.style.outline = 'none';
        scene.imageryLayers.addImageryProvider(new Borders());
        // a small painted world under the photos, so the poles are not empty
        C.TileMapServiceImageryProvider.fromUrl(CESIUM_URL + 'Assets/Textures/NaturalEarthII').then(function (world) { scene.imageryLayers.addImageryProvider(world, 0); scene.requestRender(); }, function () { });
        city = scene.primitives.add(new City());
        names = scene.primitives.add(new C.BillboardCollection({ scene: scene }));
        credit('&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors, OpenFreeMap, OpenMapTiles');
        scene.renderError.addEventListener(function (s, error) { showMessage('The 3D Earth stopped: ' + (error && error.message || error)); });
        pose.h = spaceRange() - R;
        ready = true;
        apply();
        run();
        var first = GOOGLE_MAPS_KEY || CESIUM_ION_TOKEN ? startPhotoreal().then(hideMessage, function () {
            openData(); showMessage('Photoreal 3D did not load - check the key in open-earth.js. Showing open data', 8000);
        }) : Promise.resolve().then(function () { openData(); hideMessage(); });
        first.then(function () { scene.requestRender(); viewChanged(); whenReady.splice(0).forEach(function (fn) { fn(); }); });
        window.Sozin_Open_Earth = { scene: scene, pose: pose, apply: apply, flyTo: flyTo, cells: cells, tiles: tiles };
    };
    var ensureEarth = function (then) {
        if (ready) { if (then) { then(); } return; }
        if (then) { whenReady.push(then); }
        if (starting || !box.clientWidth || !box.clientHeight) { return; }
        starting = true;
        showMessage('Loading Earth...');
        loadLibrary().then(startEarth).catch(function (error) {
            console.error('Open Earth:', error);
            starting = false; ready = false;
            showMessage(error.message === 'engine' ? 'The 3D engine could not be downloaded - check the internet connection' : 'The 3D Earth needs WebGL, which this browser has turned off');
        });
    };
    // the tab is display:none until it is shown, so the Earth starts (and pauses) when the box gets (or loses) its size
    new ResizeObserver(function () {
        var visible = box.clientWidth > 0 && box.clientHeight > 0;
        if (widget) { widget.useDefaultRenderLoop = visible; }
        if (!visible) { keys = {}; return; }
        if (ready) { widget.resize(); scene.requestRender(); viewChanged(); run(); } else { ensureEarth(); }
    }).observe(box);
    listen();

    // =====================================================================
    //  BUTTONS AND SEARCH
    // =====================================================================
    var flat3d = function () { turnSmoothly(null, pose.pitch > -80 * RAD ? -PI / 2 : -35 * RAD, 900); };
    var goToSpace = function () { flyTo(pose.lon, pose.lat, spaceRange() - R, 0, -PI / 2, 2.5, 0); };
    var button = function (name, fn) { win.querySelector('.Open_Earth_' + name).addEventListener('click', function () { if (ready) { fn(); } this.blur(); }); };
    button('Zoom_In_Button', function () { var m = middle(); addZoom(0.8, m.x, m.y); });
    button('Zoom_Out_Button', function () { var m = middle(); addZoom(-0.8, m.x, m.y); });
    button('Tilt_Button', flat3d);
    // compass: first press points north, a second press also looks straight down
    button('Compass_Button', function () { var h = C.Math.negativePiToPi(pose.heading); turnSmoothly(0, Math.abs(h) > 0.02 ? null : -PI / 2); });
    button('Help_Button', function () { help.hidden = !help.hidden; });
    button('Credits_Button', function () { credits.classList.toggle('Open_Earth_Credits_Folded'); });
    button('Locate_Button', function () { locate(); });

    var dot2 = null;
    var locate = function () {
        if (!navigator.geolocation) { showMessage('Location is not available in this browser', 4000); return; }
        showMessage('Finding your location...');
        navigator.geolocation.getCurrentPosition(function (position) {
            hideMessage();
            var lon = position.coords.longitude * RAD, lat = position.coords.latitude * RAD;
            groundAt(lon, lat).then(function (g) {
                dot2 = dot2 || scene.primitives.add(new C.PointPrimitiveCollection());
                dot2.removeAll();
                dot2.add({ position: C.Cartesian3.fromRadians(lon, lat, g + 2), pixelSize: 11, color: C.Color.fromCssColorString('#2f80ff'), outlineColor: C.Color.WHITE, outlineWidth: 2, disableDepthTestDistance: Infinity });
                flyTo(lon, lat, 900, 0, -40 * RAD, 4, g);
            });
        }, function () {
            showMessage('Location not available - allow location access for this page', 4000);
        }, { enableHighAccuracy: true, timeout: 10000 });
    };

    // type a place (or "latitude, longitude") and press Enter to fly there
    var flyToArea = function (west, south, east, north) {
        if (east < west) { east += 2 * PI; }
        var lon = (west + east) / 2, lat = (south + north) / 2;
        var tall = (north - south) * R, wide = (east - west) * R * Math.cos(lat) * box.clientHeight / box.clientWidth;
        var range = clamp(Math.max(tall, wide) * 1.15 / (2 * Math.tan(camera.frustum.fovy / 2)), 700, 2e7);
        // cities and smaller places are shown in 3D, countries from above
        groundAt(lon, lat).then(function (g) { flyTo(lon, lat, range, 0, range < 60000 ? -45 * RAD : -PI / 2, 4.5, g); });
    };
    var flyToSearch = function (text) {
        var n = text.match(/^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/);
        if (n && Math.abs(+n[1]) <= 90 && Math.abs(+n[2]) <= 180) {
            groundAt(+n[2] * RAD, +n[1] * RAD).then(function (g) { flyTo(+n[2] * RAD, +n[1] * RAD, 1200, 0, -45 * RAD, 4.5, g); });
            return;
        }
        showMessage('Searching...');
        var none = function () { showMessage('No place found for "' + text + '"', 4000); };
        var failed = function () { showMessage('Search is not available right now', 4000); };
        if (photoreal) { // Google's 3D may only be used together with Google's own search
            var finder = GOOGLE_MAPS_KEY ? new C.GoogleGeocoderService({ key: GOOGLE_MAPS_KEY }) : new C.IonGeocoderService({ scene: scene, accessToken: CESIUM_ION_TOKEN, geocodeProviderType: C.IonGeocodeProviderType.GOOGLE });
            finder.geocode(text).then(function (list) {
                if (!list || !list.length) { none(); return; }
                hideMessage();
                var to = list[0].destination;
                if (to instanceof C.Rectangle) { flyToArea(to.west, to.south, to.east, to.north); }
                else { var c = C.Cartographic.fromCartesian(to); flyToArea(c.longitude, c.latitude, c.longitude, c.latitude); }
            }).catch(failed);
            return;
        }
        fetch('https://photon.komoot.io/api/?limit=5&lang=en&q=' + encodeURIComponent(text)).then(function (r) { return r.json(); }).then(function (result) {
            var hit = result.features && result.features[0];
            if (!hit) { none(); return; }
            hideMessage();
            var e = hit.properties.extent, c = hit.geometry.coordinates; // extent: west, north, east, south
            if (e) { flyToArea(e[0] * RAD, e[3] * RAD, e[2] * RAD, e[1] * RAD); } else { flyToArea(c[0] * RAD, c[1] * RAD, c[0] * RAD, c[1] * RAD); }
        }).catch(failed);
    };
    searchInput.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter') { return; }
        var text = searchInput.value.trim();
        if (!text) { return; }
        searchInput.blur();
        if (!win.querySelector('.Open_Earth_Tab_World').classList.contains('Open_Earth_Tab_Active')) { win.querySelector('.Open_Earth_Nav_Button[aria-label="World"]').click(); }
        // wait one frame so the tab has a size before the Earth starts
        requestAnimationFrame(function () { ensureEarth(function () { flyToSearch(text); }); });
    });
})();

/*
    ======================================================================
    Light Data Extractor
    Version : 1.0
    Author  : Graph Team
    Contact : graph.support@gmail.com
    Install : Place in Scripts/ScriptUI Panels/
    License : GPL-2.0-or-later

    This program is free software: you can redistribute it and/or modify it
    under the terms of the GNU General Public License as published by the Free
    Software Foundation, either version 2 of the License, or (at your option)
    any later version. It is distributed WITHOUT ANY WARRANTY. See the GNU
    General Public License for more details.
    ======================================================================
*/

(function(thisObj) {

    var scriptName = "Light Data Extractor";
    var scriptVersion = "1.0";

    var BAKED_POS_TAG = ";LDE_BAKED_POS";
    var _rigIdCounter = 0;
    function nowMs() { return (new Date()).getTime(); }
    function nextRigId() {
        _rigIdCounter++;
        return nowMs() + "_" + _rigIdCounter;
    }

    if (typeof String.prototype.trim !== "function") {
        String.prototype.trim = function() {
            return this.replace(/^\s+|\s+$/g, "");
        };
    }

    if (typeof JSON === "undefined") { JSON = {}; }
    if (typeof JSON.stringify !== "function") {
        JSON.stringify = function(val, replacer, space) {
            var padUnit = (typeof space === "number") ? new Array(space + 1).join(" ") : (space || "");
            function quote(str) {
                var s = String(str), out = '"';
                for (var i = 0; i < s.length; i++) {
                    var c = s.charAt(i), code = s.charCodeAt(i);
                    if (c === '"') out += '\\"';
                    else if (c === '\\') out += '\\\\';
                    else if (c === '\b') out += '\\b';
                    else if (c === '\f') out += '\\f';
                    else if (c === '\n') out += '\\n';
                    else if (c === '\r') out += '\\r';
                    else if (c === '\t') out += '\\t';
                    else if (code < 32 || code > 126) {
                        var hex = code.toString(16);
                        while (hex.length < 4) hex = "0" + hex;
                        out += "\\u" + hex;
                    } else out += c;
                }
                return out + '"';
            }
            function serialize(v, depth) {
                var pad = "", nextPad = "";
                if (padUnit) {
                    for (var p = 0; p < depth; p++) pad += padUnit;
                    nextPad = pad + padUnit;
                }
                if (v === null || v === undefined) return "null";
                if (typeof v === "boolean") return v ? "true" : "false";
                if (typeof v === "number") return isFinite(v) ? String(v) : "0";
                if (typeof v === "string") return quote(v);
                if (v instanceof Array) {
                    if (v.length === 0) return "[]";
                    var isPrim = (typeof v[0] !== "object" || v[0] === null);
                    var items = [];
                    for (var i = 0; i < v.length; i++) {
                        items.push(isPrim ? serialize(v[i], 0) : (nextPad + serialize(v[i], depth + 1)));
                    }
                    return isPrim ? ("[ " + items.join(", ") + " ]") : ("[\n" + items.join(",\n") + "\n" + pad + "]");
                }
                if (typeof v === "object") {
                    var keys = [];
                    for (var k in v) {
                        if (v.hasOwnProperty(k) && v[k] !== undefined) {
                            keys.push((padUnit ? nextPad : "") + quote(k) + ": " + serialize(v[k], depth + 1));
                        }
                    }
                    if (keys.length === 0) return "{}";
                    return padUnit ? ("{\n" + keys.join(",\n") + "\n" + pad + "}") : ("{" + keys.join(",") + "}");
                }
                return "null";
            }
            return serialize(val, 0);
        };
    }

    // Strict JSON reader. File contents are only ever treated as data, never evaluated.
    function parseJSONStrict(text) {
        var src = String(text), pos = 0, len = src.length;

        function fail(msg) { throw new Error("Invalid JSON at character " + pos + ": " + msg); }

        function skipSpace() {
            while (pos < len) {
                var code = src.charCodeAt(pos);
                if (code !== 32 && code !== 10 && code !== 13 && code !== 9) break;
                pos++;
            }
        }

        function readString() {
            var out = "", chunkStart = ++pos;
            while (pos < len) {
                var code = src.charCodeAt(pos);
                if (code === 34) {
                    out += src.substring(chunkStart, pos);
                    pos++;
                    return out;
                }
                if (code < 32) fail("control character in string");
                if (code !== 92) { pos++; continue; }
                out += src.substring(chunkStart, pos);
                var esc = src.charAt(pos + 1);
                pos += 2;
                if (esc === '"' || esc === "\\" || esc === "/") out += esc;
                else if (esc === "b") out += "\b";
                else if (esc === "f") out += "\f";
                else if (esc === "n") out += "\n";
                else if (esc === "r") out += "\r";
                else if (esc === "t") out += "\t";
                else if (esc === "u") {
                    var hex = src.substr(pos, 4);
                    if (!/^[0-9a-fA-F]{4}$/.test(hex)) fail("bad unicode escape");
                    out += String.fromCharCode(parseInt(hex, 16));
                    pos += 4;
                } else fail("bad escape");
                chunkStart = pos;
            }
            fail("unterminated string");
        }

        function readNumber() {
            var start = pos;
            while (pos < len && "+-.0123456789eE".indexOf(src.charAt(pos)) !== -1) pos++;
            var token = src.substring(start, pos);
            if (!/^-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+\-]?[0-9]+)?$/.test(token)) fail("bad number");
            return parseFloat(token);
        }

        function readLiteral(word, value) {
            if (src.substr(pos, word.length) !== word) fail("unexpected token");
            pos += word.length;
            return value;
        }

        function readValue() {
            skipSpace();
            var c = src.charAt(pos);
            if (c === "{") {
                var obj = {};
                pos++;
                skipSpace();
                if (src.charAt(pos) === "}") { pos++; return obj; }
                while (true) {
                    skipSpace();
                    if (src.charAt(pos) !== '"') fail("expected property name");
                    var key = readString();
                    skipSpace();
                    if (src.charAt(pos) !== ":") fail("expected ':'");
                    pos++;
                    obj[key] = readValue();
                    skipSpace();
                    var afterProp = src.charAt(pos++);
                    if (afterProp === "}") return obj;
                    if (afterProp !== ",") { pos--; fail("expected ',' or '}'"); }
                }
            }
            if (c === "[") {
                var arr = [];
                pos++;
                skipSpace();
                if (src.charAt(pos) === "]") { pos++; return arr; }
                while (true) {
                    arr.push(readValue());
                    skipSpace();
                    var afterItem = src.charAt(pos++);
                    if (afterItem === "]") return arr;
                    if (afterItem !== ",") { pos--; fail("expected ',' or ']'"); }
                }
            }
            if (c === '"') return readString();
            if (c === "t") return readLiteral("true", true);
            if (c === "f") return readLiteral("false", false);
            if (c === "n") return readLiteral("null", null);
            return readNumber();
        }

        var result = readValue();
        skipSpace();
        if (pos < len) fail("unexpected trailing content");
        return result;
    }

    function parseJSONSafe(text) {
        if (!text) return null;
        var clean = String(text);
        if (clean.charCodeAt(0) === 0xFEFF) clean = clean.substring(1);
        try { return parseJSONStrict(clean); }
        catch (e) { return null; }
    }

    function safeNum(val, fallback) {
        return (typeof val === "number" && isFinite(val)) ? val : fallback;
    }

    function toPlainArray(listObj) {
        if (!listObj) return [];
        if (listObj instanceof Array) return listObj;
        var arr = [];
        var len = (typeof listObj.length === "number") ? listObj.length : 0;
        for (var i = 0; i < len; i++) {
            arr.push(listObj.get ? listObj.get(i) : listObj[i]);
        }
        return arr;
    }

    function formatColorForProp(prop, rgb) {
        var r = safeNum(rgb && rgb[0], 1);
        var g = safeNum(rgb && rgb[1], 1);
        var b = safeNum(rgb && rgb[2], 1);
        return [r, g, b, 1];
    }

    function isValidLayer(lyr) {
        if (!lyr) return false;
        try {
            if (typeof Object.isValid === "function" && !Object.isValid(lyr)) return false;
            var testName = lyr.name;
            return true;
        } catch (e) { return false; }
    }

    function applyLayerAndSourceName(lyr, newName) {
        if (!isValidLayer(lyr) || !newName) return;
        try { if (lyr.source) lyr.source.name = newName; } catch (e) {}
        try { lyr.name = newName; } catch (e2) {}
    }

    function logStatus(lbl, msg, isError) {
        var formatted = (isError ? "\u2757 " : "") + msg;
        if (lbl) { lbl.text = formatted; lbl.helpTip = formatted; }
        if (isError) $.writeln("[" + scriptName + " Error] " + msg);
    }

    function rgbToHex(r, g, b) {
        function toHex(n) {
            var h = Math.max(0, Math.min(255, Math.round(n * 255))).toString(16);
            return h.length === 1 ? "0" + h : h;
        }
        return ("#" + toHex(r) + toHex(g) + toHex(b)).toUpperCase();
    }

    function selectOnlyLayer(comp, targetLayer) {
        if (!comp || !isValidLayer(targetLayer)) return false;
        for (var i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
        targetLayer.selected = true;
        return true;
    }

    function addControlEffect(layer, matchName, effectName, childMatchName, initialValue) {
        var parade = layer.property("ADBE Effect Parade");
        if (!parade) throw new Error("Layer '" + layer.name + "' cannot host effects.");
        var existing = parade.property(effectName);
        var resolvedFx = existing || parade.addProperty(matchName);
        if (!resolvedFx) throw new Error("Failed to add effect '" + effectName + "'.");
        if (!existing) resolvedFx.name = effectName;
        resolvedFx = parade.property(effectName);
        if (initialValue !== undefined && childMatchName) {
            var childProp = resolvedFx.property(childMatchName);
            if (childProp && childProp.numKeys === 0) childProp.setValue(initialValue);
        }
        return resolvedFx;
    }

    function getEffectProp(layer, effectName, childMatchName) {
        if (!isValidLayer(layer)) return null;
        var parade = layer.property("ADBE Effect Parade");
        if (!parade) return null;
        var fx = parade.property(effectName);
        return fx ? fx.property(childMatchName) : null;
    }

    function buildGuideZoneGeometry(shapeLyr) {
        if (!isValidLayer(shapeLyr)) return;
        var rootVecs = shapeLyr.property("ADBE Root Vectors Group");
        if (!rootVecs) return;
        var shapeGroup = rootVecs.addProperty("ADBE Vector Group");
        shapeGroup.name = "Sample Box";
        var vectors = shapeGroup.property("ADBE Vectors Group");
        var rectPath = vectors.addProperty("ADBE Vector Shape - Rect");
        rectPath.property("ADBE Vector Rect Size").expression = [
            "try {",
            "    var p = thisLayer.parent;",
            "    [p.effect('LDE_Sample_Width')('ADBE Slider Control-0001').value, p.effect('LDE_Sample_Height')('ADBE Slider Control-0001').value];",
            "} catch(e) { [50, 50]; }"
        ].join("\n");
        var stroke = vectors.addProperty("ADBE Vector Graphic - Stroke");
        stroke.property("ADBE Vector Stroke Color").setValue([0, 1, 0.4]);
        stroke.property("ADBE Vector Stroke Width").setValue(2);
        var fill = vectors.addProperty("ADBE Vector Graphic - Fill");
        fill.property("ADBE Vector Fill Color").setValue([0, 1, 0.4]);
        fill.property("ADBE Vector Fill Opacity").setValue(15);
        shapeLyr.locked = true;
    }

    function extractRigId(layer) {
        if (!isValidLayer(layer) || !layer.comment) return null;
        var m = layer.comment.match(/LDE_(?:DATA|LIGHT|ZONE|TARGET)\|([^\s;]+)/);
        return (m && m[1]) ? m[1] : null;
    }

    function isDataNullLayer(lyr) {
        if (!isValidLayer(lyr)) return false;
        if (lyr.comment && lyr.comment.indexOf("LDE_DATA|") === 0) return true;
        var fx = lyr.property("ADBE Effect Parade");
        return Boolean(fx && fx.property("LDE_Raw_RGB"));
    }

    function getSamplePoints(comp) {
        var pts = [];
        if (!comp || !(comp instanceof CompItem)) return pts;
        for (var i = 1; i <= comp.numLayers; i++) {
            var lyr = comp.layer(i);
            if (isDataNullLayer(lyr)) pts.push(lyr);
        }
        return pts;
    }

    function getDisplayRigName(nullLayer) {
        if (!isValidLayer(nullLayer)) return "LDE Rig";
        var rawName = nullLayer.name || (nullLayer.source ? nullLayer.source.name : "LDE Rig");
        return rawName.replace(/ Data$/, "");
    }

    function getRigLightLayer(comp, nullLayer) {
        if (!comp || !isValidLayer(nullLayer)) return null;
        var rigId = extractRigId(nullLayer);
        var baseName = getDisplayRigName(nullLayer);
        var fallback = null;
        for (var i = 1; i <= comp.numLayers; i++) {
            var lyr = comp.layer(i);
            if (!isValidLayer(lyr) || lyr.matchName !== "ADBE Light Layer") continue;
            if (rigId && lyr.comment && lyr.comment.indexOf("LDE_LIGHT|" + rigId) === 0) return lyr;
            if (lyr.comment === "LDE_SOURCE:" + nullLayer.name) return lyr;
            if (lyr.name === baseName) fallback = lyr;
        }
        return fallback;
    }

    function getRigTargetLayer(comp, nullLayer) {
        if (!comp || !isValidLayer(nullLayer)) return null;
        var rigId = extractRigId(nullLayer);
        var baseName = getDisplayRigName(nullLayer);
        for (var i = 1; i <= comp.numLayers; i++) {
            var lyr = comp.layer(i);
            if (!isValidLayer(lyr)) continue;
            if (rigId && lyr.comment && lyr.comment.indexOf("LDE_TARGET|" + rigId) === 0) return lyr;
        }
        var byName = comp.layer(baseName + " Target");
        return isValidLayer(byName) ? byName : null;
    }

    function getRigZoneLayer(comp, nullLayer) {
        if (!comp || !isValidLayer(nullLayer)) return null;
        var rigId = extractRigId(nullLayer);
        var baseName = getDisplayRigName(nullLayer);
        for (var i = 1; i <= comp.numLayers; i++) {
            var lyr = comp.layer(i);
            if (!isValidLayer(lyr)) continue;
            if (rigId && lyr.comment && lyr.comment.indexOf("LDE_ZONE|" + rigId) === 0) return lyr;
        }
        var byName = comp.layer(baseName + " Zone");
        return isValidLayer(byName) ? byName : null;
    }

    function uniqueName(comp, base) {
        var cleanBase = String(base || "").replace(/^\s+|\s+$/g, "");
        if (!cleanBase) cleanBase = "LDE Point";
        function nameExists(candidate) {
            for (var i = 1; i <= comp.numLayers; i++) {
                var lyr = comp.layer(i);
                var n = lyr.name;
                var sn = lyr.source ? lyr.source.name : "";
                if (n === candidate || n === candidate + " Data" || n === candidate + " Zone" || n === candidate + " Target") return true;
                if (sn === candidate + " Data" || sn === candidate + " Target") return true;
            }
            return false;
        }
        var candidate = cleanBase, idx = 1, attempts = 0;
        while (nameExists(candidate)) {
            if (++attempts > 999) throw new Error("Too many similar layer names");
            candidate = cleanBase + " " + idx++;
        }
        return candidate;
    }

    function isLightFollowingNull(lightLyr) {
        if (!isValidLayer(lightLyr)) return false;
        var posProp = lightLyr.property("ADBE Transform Group").property("ADBE Position");
        return Boolean(posProp && posProp.expressionEnabled && posProp.expression && posProp.expression.indexOf("LDE_Light_XY_Follow") !== -1);
    }

    function getLightOffsetsAndZ(nullLyr, lightLyr) {
        if (!isValidLayer(lightLyr) || !isValidLayer(nullLyr)) return { x: 0, y: 0, z: -250 };
        var comp = lightLyr.containingComp;
        var posProp = lightLyr.property("ADBE Transform Group").property("ADBE Position");
        var nullPosProp = nullLyr.property("ADBE Transform Group").property("ADBE Position");
        if (!posProp || !nullPosProp) return { x: 0, y: 0, z: -250 };
        var rawVal = posProp.valueAtTime(comp.time, true);
        var zVal = rawVal.length > 2 ? rawVal[2] : -250;
        if (isLightFollowingNull(lightLyr)) {
            return { x: rawVal[0] - (comp.width / 2), y: rawVal[1] - (comp.height / 2), z: zVal };
        } else {
            var nullWorld = nullPosProp.valueAtTime(comp.time, false);
            var lightWorld = posProp.valueAtTime(comp.time, false);
            return {
                x: lightWorld[0] - nullWorld[0],
                y: lightWorld[1] - nullWorld[1],
                z: lightWorld.length > 2 ? lightWorld[2] : zVal
            };
        }
    }

    function setLightXYOffsets(nullLyr, lightLyr, offX, offY) {
        if (!isValidLayer(lightLyr) || !isValidLayer(nullLyr)) return;
        var comp = lightLyr.containingComp;
        if (!comp) return;
        var posProp = lightLyr.property("ADBE Transform Group").property("ADBE Position");
        var nullPosProp = nullLyr.property("ADBE Transform Group").property("ADBE Position");
        if (!posProp || !nullPosProp) return;
        var following = isLightFollowingNull(lightLyr);
        if (posProp.numKeys === 0) {
            var rawVal = posProp.valueAtTime(comp.time, true);
            var curZ = rawVal.length > 2 ? rawVal[2] : -250;
            if (following) posProp.setValue([(comp.width / 2) + offX, (comp.height / 2) + offY, curZ]);
            else {
                var nullWorld = nullPosProp.valueAtTime(comp.time, false);
                posProp.setValue([nullWorld[0] + offX, nullWorld[1] + offY, curZ]);
            }
        } else {
            for (var k = 1; k <= posProp.numKeys; k++) {
                var kTime = posProp.keyTime(k);
                var kVal = posProp.keyValue(k);
                var kZ = kVal.length > 2 ? kVal[2] : -250;
                if (following) posProp.setValueAtKey(k, [(comp.width / 2) + offX, (comp.height / 2) + offY, kZ]);
                else {
                    var nW = nullPosProp.valueAtTime(kTime, false);
                    posProp.setValueAtKey(k, [nW[0] + offX, nW[1] + offY, kZ]);
                }
            }
        }
    }

    function setLightZDepthOnly(lightLyr, newZ) {
        if (!isValidLayer(lightLyr)) return;
        var comp = lightLyr.containingComp;
        if (!comp) return;
        var posProp = lightLyr.property("ADBE Transform Group").property("ADBE Position");
        if (!posProp) return;
        if (posProp.numKeys === 0) {
            var rawVal = posProp.valueAtTime(comp.time, true);
            posProp.setValue([rawVal[0], rawVal[1], newZ]);
        } else {
            for (var k = 1; k <= posProp.numKeys; k++) {
                var kVal = posProp.keyValue(k);
                posProp.setValueAtKey(k, [kVal[0], kVal[1], newZ]);
            }
        }
    }

    function simplifyPropertyKeys(prop, tolerance, maxBudgetMs) {
        if (!prop || prop.numKeys < 3) return 0;
        var budget = maxBudgetMs || 2500;
        var startTime = nowMs();
        var originalCount = prop.numKeys;
        var keys = [];
        for (var i = 1; i <= prop.numKeys; i++) {
            keys.push({ time: prop.keyTime(i), value: prop.keyValue(i) });
        }
        var keepIndices = {};
        keepIndices[0] = true;
        keepIndices[keys.length - 1] = true;
        var stack = [[0, keys.length - 1]];
        var timedOut = false;
        while (stack.length > 0) {
            if ((nowMs() - startTime) > budget) { timedOut = true; break; }
            var range = stack.pop();
            var startIndex = range[0], endIndex = range[1];
            if (endIndex <= startIndex + 1) continue;
            var maxDist = -1, indexMax = -1;
            var startPt = keys[startIndex], endPt = keys[endIndex];
            var dt = endPt.time - startPt.time;
            if (dt <= 0) continue;
            for (var m = startIndex + 1; m < endIndex; m++) {
                var pt = keys[m];
                var t = (pt.time - startPt.time) / dt;
                var maxArrDist = 0;
                if (typeof pt.value === "number") {
                    var interpVal = startPt.value + (endPt.value - startPt.value) * t;
                    maxArrDist = Math.abs(pt.value - interpVal);
                } else if (pt.value instanceof Array) {
                    for (var c = 0; c < pt.value.length; c++) {
                        var iv = startPt.value[c] + (endPt.value[c] - startPt.value[c]) * t;
                        var d = Math.abs(pt.value[c] - iv);
                        if (d > maxArrDist) maxArrDist = d;
                    }
                }
                if (maxArrDist > maxDist) { maxDist = maxArrDist; indexMax = m; }
            }
            if (maxDist > tolerance && indexMax !== -1) {
                keepIndices[indexMax] = true;
                stack.push([startIndex, indexMax]);
                stack.push([indexMax, endIndex]);
            }
        }
        if (timedOut) {
            for (var s = 0; s < stack.length; s++) {
                for (var kIdx = stack[s][0]; kIdx <= stack[s][1]; kIdx++) keepIndices[kIdx] = true;
            }
        }
        for (var k = keys.length - 1; k >= 0; k--) {
            if (!keepIndices[k]) {
                var curIdx = prop.nearestKeyIndex(keys[k].time);
                if (curIdx > 0 && curIdx <= prop.numKeys) {
                    if (Math.abs(prop.keyTime(curIdx) - keys[k].time) < 0.0001) prop.removeKey(curIdx);
                }
            }
        }
        return originalCount - prop.numKeys;
    }

    var LDE_Core = {
        Time: {
            getBounds: function(comp, useWorkArea) {
                var fps = 1 / comp.frameDuration;
                var startT = useWorkArea ? comp.workAreaStart : 0;
                var dur = useWorkArea ? comp.workAreaDuration : comp.duration;
                var startFrame = Math.round(startT * fps);
                var frameCount = Math.max(1, Math.round(dur * fps));
                var endFrame = startFrame + frameCount - 1;
                return { fps: fps, frameDur: comp.frameDuration, startFrame: startFrame, endFrame: endFrame };
            },
            frameToTime: function(frameIndex, fps) { return frameIndex / fps; }
        },

        Expressions: {
            buildRawRGB: function() {
                return [
                    "// LDE RGB Sampler",
                    "thisLayer.transform.position; thisLayer.transform.scale;",
                    "var src = null;",
                    "try { src = effect('LDE_Source_Layer')('ADBE Layer Control-0001'); } catch(e) { src = null; }",
                    "if (!src) {",
                    "    value;",
                    "} else {",
                    "    var smoothF = Math.max(0, Math.round(effect('LDE_Smooth')('ADBE Slider Control-0001').valueAtTime(time)));",
                    "    var offsetF = Math.round(effect('LDE_Offset')('ADBE Slider Control-0001').valueAtTime(time));",
                    "    var sat = 1;",
                    "    try { sat = Math.max(0, effect('LDE_Saturation')('ADBE Slider Control-0001').valueAtTime(time) / 100); } catch(e) { sat = 1; }",
                    "    var aw = 0;",
                    "    try { aw = Math.max(0, Math.min(100, effect('LDE_Alpha_Weight')('ADBE Slider Control-0001').valueAtTime(time))) / 100; } catch(e) { aw = 0; }",
                    "    var fd = thisComp.frameDuration;",
                    "    var sampleTime = time - (offsetF * fd);",
                    "    var rx = Math.max(0.5, effect('LDE_Sample_Width')('ADBE Slider Control-0001').valueAtTime(sampleTime) / 2);",
                    "    var ry = Math.max(0.5, effect('LDE_Sample_Height')('ADBE Slider Control-0001').valueAtTime(sampleTime) / 2);",
                    "    var rr = 0, gg = 0, bb = 0, cnt = 0;",
                    "    if (smoothF > 0) {",
                    "        for (var s = -smoothF; s <= smoothF; s++) {",
                    "            var st = sampleTime + (s * fd);",
                    "            var p = src.fromComp(thisLayer.toComp(thisLayer.anchorPoint, st), st);",
                    "            var c = src.sampleImage(p, [rx, ry], false, st);",
                    "            var a = c.length > 3 ? c[3] : 1;",
                    "            var sr = c[0], sg = c[1], sb = c[2];",
                    "            if (aw > 0 && a > 0.001) {",
                    "                sr = c[0] * (1 - aw) + Math.min(1, c[0] / a) * aw;",
                    "                sg = c[1] * (1 - aw) + Math.min(1, c[1] / a) * aw;",
                    "                sb = c[2] * (1 - aw) + Math.min(1, c[2] / a) * aw;",
                    "            }",
                    "            rr += sr; gg += sg; bb += sb; cnt++;",
                    "        }",
                    "        rr /= cnt; gg /= cnt; bb /= cnt;",
                    "    } else {",
                    "        var p = src.fromComp(thisLayer.toComp(thisLayer.anchorPoint, sampleTime), sampleTime);",
                    "        var c = src.sampleImage(p, [rx, ry], false, sampleTime);",
                    "        var a = c.length > 3 ? c[3] : 1;",
                    "        rr = c[0]; gg = c[1]; bb = c[2];",
                    "        if (aw > 0 && a > 0.001) {",
                    "            rr = c[0] * (1 - aw) + Math.min(1, c[0] / a) * aw;",
                    "            gg = c[1] * (1 - aw) + Math.min(1, c[1] / a) * aw;",
                    "            bb = c[2] * (1 - aw) + Math.min(1, c[2] / a) * aw;",
                    "        }",
                    "    }",
                    "    var luma = (0.299 * rr) + (0.587 * gg) + (0.114 * bb);",
                    "    rr = Math.max(0, Math.min(1, luma + (rr - luma) * sat));",
                    "    gg = Math.max(0, Math.min(1, luma + (gg - luma) * sat));",
                    "    bb = Math.max(0, Math.min(1, luma + (bb - luma) * sat));",
                    "    [rr, gg, bb, 1];",
                    "}"
                ].join("\n");
            },

            buildIntensity: function() {
                return [
                    "// LDE Intensity Mapper",
                    "try {",
                    "    var rgb = effect('LDE_Raw_RGB')('ADBE Color Control-0001').value;",
                    "    var bp = effect('LDE_Black_Point')('ADBE Slider Control-0001').valueAtTime(time) / 100;",
                    "    var wp = effect('LDE_White_Point')('ADBE Slider Control-0001').valueAtTime(time) / 100;",
                    "    var mult = effect('LDE_Intensity_Mult')('ADBE Slider Control-0001').valueAtTime(time);",
                    "    var luma = (0.299 * rgb[0]) + (0.587 * rgb[1]) + (0.114 * rgb[2]);",
                    "    if (wp <= bp) wp = bp + 0.001;",
                    "    var adj = Math.max(0, Math.min(1, (luma - bp) / (wp - bp)));",
                    "    adj * mult;",
                    "} catch(e) { value; }"
                ].join("\n");
            },

            buildLiveTarget: function(propType, sourceName, isLight) {
                var isColor = (propType === "color");
                var propAccess = isColor
                    ? "nullLyr.effect('LDE_Raw_RGB')('ADBE Color Control-0001').value;"
                    : "nullLyr.effect('LDE_Intensity_Output')('ADBE Slider Control-0001').value;";
                var safeName = JSON.stringify(sourceName);
                if (isLight) {
                    return [
                        "// LDE_Target_Expr",
                        "try {",
                        "    var nullLyr = thisComp.layer(" + safeName + ");",
                        "    nullLyr.transform.position;",
                        "    " + propAccess,
                        "} catch(e) { value; }"
                    ].join("\n");
                } else {
                    return [
                        "// LDE_Target_Expr",
                        "try {",
                        "    var nullLyr = effect('LDE_Source_Null')('ADBE Layer Control-0001');",
                        "    nullLyr.transform.position;",
                        "    " + propAccess,
                        "} catch(e) { value; }"
                    ].join("\n");
                }
            },

            buildLightPositionFollow: function(sourceName) {
                var safeName = JSON.stringify(sourceName);
                return [
                    "// LDE_Light_XY_Follow",
                    "try {",
                    "    var nullLyr = thisComp.layer(" + safeName + ");",
                    "    var p = nullLyr.toComp(nullLyr.anchorPoint);",
                    "    var ox = value[0] - (thisComp.width / 2);",
                    "    var oy = value[1] - (thisComp.height / 2);",
                    "    [p[0] + ox, p[1] + oy, value[2]];",
                    "} catch(e) { value; }"
                ].join("\n");
            },

            buildPointOfInterestFollow: function(targetName) {
                var safeTarget = JSON.stringify(targetName);
                return [
                    "// LDE_Look_At_Target_POI",
                    "try {",
                    "    var targetLyr = thisComp.layer(" + safeTarget + ");",
                    "    targetLyr.toWorld(targetLyr.anchorPoint);",
                    "} catch(e) { value; }"
                ].join("\n");
            }
        },

        extractDataAtFrame: function(nullLayer, lightLayer, targetLayer, frameIndex, fps) {
            var t = this.Time.frameToTime(frameIndex, fps);
            var rgbProp = getEffectProp(nullLayer, "LDE_Raw_RGB", "ADBE Color Control-0001");
            var intProp = getEffectProp(nullLayer, "LDE_Intensity_Output", "ADBE Slider Control-0001");
            var rgb = rgbProp ? rgbProp.valueAtTime(t, false) : [0, 0, 0, 1];
            var intensity = intProp ? intProp.valueAtTime(t, false) : 0;
            var luma = (0.299 * rgb[0]) + (0.587 * rgb[1]) + (0.114 * rgb[2]);

            var pos = [0, 0, 0];
            if (isValidLayer(lightLayer)) {
                var lightPosProp = lightLayer.property("ADBE Transform Group").property("ADBE Position");
                if (lightPosProp) {
                    var lp = lightPosProp.valueAtTime(t, false);
                    pos = [lp[0], lp[1], lp.length > 2 ? lp[2] : 0];
                }
            } else if (isValidLayer(nullLayer)) {
                var nullPosProp = nullLayer.property("ADBE Transform Group").property("ADBE Position");
                if (nullPosProp) {
                    var np = nullPosProp.valueAtTime(t, false);
                    pos = [np[0], np[1], np.length > 2 ? np[2] : 0];
                }
            }

            var targetPos = null;
            if (isValidLayer(targetLayer)) {
                var tPosProp = targetLayer.property("ADBE Transform Group").property("ADBE Position");
                if (tPosProp) {
                    var tp = tPosProp.valueAtTime(t, false);
                    targetPos = [tp[0], tp[1], tp.length > 2 ? tp[2] : 0];
                }
            } else if (isValidLayer(lightLayer) && lightLayer.lightType === LightType.SPOT) {
                var poiProp = lightLayer.property("ADBE Transform Group").property("ADBE Anchor Point");
                if (poiProp) {
                    var poi = poiProp.valueAtTime(t, false);
                    targetPos = [poi[0], poi[1], poi.length > 2 ? poi[2] : 0];
                }
            }

            return {
                frame: frameIndex, time: t,
                rgb: [rgb[0], rgb[1], rgb[2]], luma: luma, intensity: intensity,
                position: pos, targetPosition: targetPos
            };
        }
    };

    // ------------------------------------------------------------------
    // FOOTAGE EXPORT: lets Blender rebuild the footage plate with the same cut
    // ------------------------------------------------------------------
    var IMAGE_SEQUENCE_EXTENSIONS = /\.(jpe?g|png|tiff?|exr|dpx|tga|bmp|psd|cin|hdr|webp|sgi|rgb)$/i;

    function findRigFootageLayer(comp, dataNulls) {
        var counts = {}, best = null, bestCount = 0;
        for (var i = 0; i < dataNulls.length; i++) {
            var ctrl = getEffectProp(dataNulls[i], "LDE_Source_Layer", "ADBE Layer Control-0001");
            var idx = ctrl ? ctrl.value : 0;
            if (!(idx > 0 && idx <= comp.numLayers)) continue;
            counts[idx] = (counts[idx] || 0) + 1;
            if (counts[idx] > bestCount) { bestCount = counts[idx]; best = comp.layer(idx); }
        }
        return best;
    }

    function isPropAnimated(prop) {
        return Boolean(prop && (prop.numKeys > 0 || (prop.expressionEnabled && prop.expression)));
    }

    // Returns { data, warnings }. data is null when Blender can't use the footage.
    function collectFootageData(comp, dataNulls, bounds) {
        var warnings = [];
        var lyr = findRigFootageLayer(comp, dataNulls);
        if (!isValidLayer(lyr)) {
            return { data: null, warnings: ["No footage layer is linked to the lights, so footage wasn't included."] };
        }
        var src = lyr.source;
        if (src instanceof CompItem) {
            return { data: null, warnings: ["The footage layer is a pre-comp, which Blender can't load, so footage wasn't included."] };
        }
        if (!(src instanceof FootageItem) || !(src.mainSource instanceof FileSource) || !src.mainSource.file) {
            return { data: null, warnings: ["The footage layer has no file on disk, so footage wasn't included."] };
        }

        var file = src.mainSource.file;
        var kind = src.mainSource.isStill ? "still" : (IMAGE_SEQUENCE_EXTENSIONS.test(file.fsName) ? "sequence" : "movie");
        var fps = bounds.fps;
        var t0 = bounds.startFrame / fps;
        var tg = lyr.property("ADBE Transform Group");
        var anchorProp = tg.property("ADBE Anchor Point");
        var posProp = tg.property("ADBE Position");
        var scaleProp = tg.property("ADBE Scale");
        var rotProp = tg.property("ADBE Rotate Z");

        if (lyr.threeDLayer || lyr.parent || isPropAnimated(anchorProp) || isPropAnimated(posProp) || isPropAnimated(scaleProp) || isPropAnimated(rotProp)) {
            warnings.push("The footage layer is 3D, parented, or animated. Blender places it where it is on the first frame.");
        }
        var parade = lyr.property("ADBE Effect Parade");
        if (parade && parade.numProperties > 0) warnings.push("Blender won't show the effects on the footage layer.");
        var masks = lyr.property("ADBE Mask Parade");
        if (masks && masks.numProperties > 0) warnings.push("Blender won't show the masks on the footage layer.");
        if (comp.activeCamera) warnings.push("This comp has its own camera. Blender uses a default 50 mm camera instead.");

        // Corners of the layer in comp pixels, from its transform on the first exported frame.
        var a = anchorProp.valueAtTime(t0, false);
        var p = posProp.valueAtTime(t0, false);
        var s = scaleProp.valueAtTime(t0, false);
        var rad = rotProp.valueAtTime(t0, false) * Math.PI / 180;
        var cosR = Math.cos(rad), sinR = Math.sin(rad);
        var par = (src.pixelAspect || 1) / (comp.pixelAspect || 1);
        var w = src.width, h = src.height;
        var layerCorners = [[0, 0], [w, 0], [w, h], [0, h]];
        var corners = [];
        for (var c = 0; c < 4; c++) {
            var dx = (layerCorners[c][0] - a[0]) * (s[0] / 100) * par;
            var dy = (layerCorners[c][1] - a[1]) * (s[1] / 100);
            corners.push([
                Number((p[0] + dx * cosR - dy * sinR).toFixed(3)),
                Number((p[1] + dx * sinR + dy * cosR).toFixed(3))
            ]);
        }

        // Which source frame shows on each exported comp frame, and whether the layer is visible.
        var srcFps = src.frameRate || fps;
        var frameCount = (kind === "still") ? 1 : Math.max(1, Math.round(src.duration * srcFps));
        var remapProp = lyr.timeRemapEnabled ? lyr.property("ADBE Time Remapping") : null;
        var stretch = lyr.stretch || 100;
        var sourceFrames = [], visible = [];
        for (var f = bounds.startFrame; f <= bounds.endFrame; f++) {
            var t = f / fps;
            var sourceTime = remapProp ? remapProp.valueAtTime(t, false) : (t - lyr.startTime) * 100 / stretch;
            var idx = (kind === "still") ? 0 : Math.floor(sourceTime * srcFps + 0.001);
            sourceFrames.push(Math.max(0, Math.min(frameCount - 1, idx)));
            visible.push((lyr.enabled && t >= lyr.inPoint - 0.0001 && t < lyr.outPoint - 0.0001) ? 1 : 0);
        }

        return {
            data: {
                layerName: lyr.name,
                path: file.fsName,
                kind: kind,
                width: w,
                height: h,
                fps: Number(srcFps.toFixed(4)),
                frameCount: frameCount,
                compPixelAspect: comp.pixelAspect || 1,
                corners: corners,
                sourceFrames: sourceFrames,
                visible: visible
            },
            warnings: warnings
        };
    }

    var LDE_LinkManager = {
        records: [],

        prune: function() {
            for (var i = this.records.length - 1; i >= 0; i--) {
                if (!isValidLayer(this.records[i].layer)) this.records.splice(i, 1);
            }
        },

        clone: function(value) {
            if (value instanceof Array) {
                var result = [];
                for (var i = 0; i < value.length; i++) result.push(this.clone(value[i]));
                return result;
            }
            return value;
        },

        find: function(layer) {
            this.prune();
            if (!isValidLayer(layer)) return null;
            for (var i = 0; i < this.records.length; i++) {
                if (this.records[i].layer === layer) return this.records[i];
            }
            return null;
        },

        effect: function(layer, name, matchName) {
            var effects = layer.property("ADBE Effect Parade"), found = null;
            if (!effects) throw new Error("Target cannot host expression controls.");
            for (var i = 1; i <= effects.numProperties; i++) {
                var item = effects.property(i);
                if (item.name !== name) continue;
                if (found || item.matchName !== matchName) {
                    throw new Error("Conflicting effect named " + name + " on " + layer.name);
                }
                found = item;
            }
            return found;
        },

        specs: function(layer) {
            var light = (layer.matchName === "ADBE Light Layer");
            var s = [
                { type: "intensity", isNative: light, name: "LDE_Intensity", match: "ADBE Slider Control", child: "ADBE Slider Control-0001" },
                { type: "color", isNative: light, name: "LDE_Color", match: "ADBE Color Control", child: "ADBE Color Control-0001" }
            ];
            if (!light) {
                s.push({ type: "route", isNative: false, name: "LDE_Source_Null", match: "ADBE Layer Control", child: "ADBE Layer Control-0001" });
            }
            return s;
        },

        resolve: function(layer, spec) {
            if (!isValidLayer(layer)) return null;
            if (spec.isNative) {
                var group = layer.property("ADBE Light Options Group");
                return group ? group.property(spec.type === "intensity" ? "ADBE Light Intensity" : "ADBE Light Color") : null;
            }
            var effect = this.effect(layer, spec.name, spec.match);
            return effect ? effect.property(spec.child) : null;
        },

        getTargetProp: function(layer, type) {
            return this.resolve(layer, this.specs(layer)[type === "intensity" ? 0 : 1]);
        },

        readEase: function(ease) {
            var result = [];
            for (var i = 0; i < ease.length; i++) result.push({ speed: ease[i].speed, influence: ease[i].influence });
            return result;
        },

        makeEase: function(ease) {
            var result = [];
            for (var i = 0; i < ease.length; i++) result.push(new KeyframeEase(ease[i].speed, ease[i].influence));
            return result;
        },

        capture: function(prop, layer, isRoute) {
            var self = this;
            function readValue(value) {
                return isRoute ? { layer: value ? layer.containingComp.layer(value) : null } : self.clone(value);
            }
            var state = {
                expression: prop.expression, enabled: prop.expressionEnabled,
                value: prop.numKeys ? null : readValue(prop.valueAtTime(layer.containingComp.time, true)),
                keys: [], isRoute: isRoute
            };
            for (var k = 1; k <= prop.numKeys; k++) {
                var key = {
                    time: prop.keyTime(k), value: readValue(prop.keyValue(k)),
                    inType: prop.keyInInterpolationType(k), outType: prop.keyOutInterpolationType(k),
                    selected: prop.keySelected(k)
                };
                if (!isRoute) {
                    key.inEase = this.readEase(prop.keyInTemporalEase(k));
                    key.outEase = this.readEase(prop.keyOutTemporalEase(k));
                    key.continuous = prop.keyTemporalContinuous(k);
                    key.autoBezier = prop.keyTemporalAutoBezier(k);
                }
                if (typeof prop.keyLabel === "function") key.label = prop.keyLabel(k);
                state.keys.push(key);
            }
            return state;
        },

        restoreProperty: function(prop, state) {
            var self = this;
            function valueOf(value) {
                if (!state.isRoute) return self.clone(value);
                if (!isValidLayer(value.layer)) return 0;
                return value.layer.index;
            }
            prop.expression = "";
            while (prop.numKeys) prop.removeKey(prop.numKeys);
            if (!state.keys.length) prop.setValue(valueOf(state.value));
            var i, key;
            for (i = 0; i < state.keys.length; i++) {
                key = state.keys[i];
                prop.setValueAtTime(key.time, valueOf(key.value));
            }
            for (i = 0; i < state.keys.length; i++) {
                key = state.keys[i];
                if (!state.isRoute) prop.setTemporalEaseAtKey(i + 1, this.makeEase(key.inEase), this.makeEase(key.outEase));
                prop.setInterpolationTypeAtKey(i + 1, key.inType, key.outType);
                if (!state.isRoute) {
                    prop.setTemporalContinuousAtKey(i + 1, key.continuous);
                    prop.setTemporalAutoBezierAtKey(i + 1, key.autoBezier);
                }
                if (key.label !== undefined) prop.setLabelAtKey(i + 1, key.label);
                prop.setSelectedAtKey(i + 1, key.selected);
            }
            prop.expression = state.expression;
            if (state.expression) prop.expressionEnabled = state.enabled;
        },

        snapshot: function(layer) {
            var specs = this.specs(layer), entries = [];
            for (var i = 0; i < specs.length; i++) {
                var prop = this.resolve(layer, specs[i]);
                if (prop && !prop.canSetExpression) throw new Error("Target property cannot accept expressions.");
                entries.push({ spec: specs[i], state: prop ? this.capture(prop, layer, specs[i].type === "route") : null });
            }
            return entries;
        },

        ensureControls: function(layer, entries) {
            for (var i = 0; i < entries.length; i++) {
                var spec = entries[i].spec;
                if (!this.resolve(layer, spec)) {
                    var fx = layer.property("ADBE Effect Parade").addProperty(spec.match);
                    fx.name = spec.name;
                }
            }
        },

        link: function(layer, source, owner, rigId) {
            if (!isValidLayer(layer) || !isValidLayer(source)) throw new Error("Invalid source or target layer.");
            var record = this.find(layer);
            if (record && record.owner !== owner && record.owner !== "System_AutoRig" && record.owner !== "System_ImportRig") {
                throw new Error("This target already belongs to another link row.");
            }
            if (layer.containingComp !== source.containingComp) throw new Error("Source and target must be in the same composition.");

            if (!record) {
                record = { layer: layer, source: source, owner: owner, entries: this.snapshot(layer), posState: null, poiState: null, mode: "captured" };
                this.records.push(record);
            }
            try {
                this.ensureControls(layer, record.entries);

                for (var i = 0; i < record.entries.length; i++) {
                    if (record.entries[i].spec.type === "route") {
                        var route = this.resolve(layer, record.entries[i].spec);
                        if (route) {
                            route.expression = "";
                            while (route.numKeys) route.removeKey(route.numKeys);
                            route.setValue(source.index);
                        }
                        break;
                    }
                }

                var isLight = (layer.matchName === "ADBE Light Layer");
                if (isLight) {
                    var resolvedRigId = rigId || extractRigId(source) || source.name;
                    layer.comment = "LDE_LIGHT|" + resolvedRigId;
                }

                var iProp = this.getTargetProp(layer, "intensity");
                var cProp = this.getTargetProp(layer, "color");
                if (iProp) {
                    iProp.expression = LDE_Core.Expressions.buildLiveTarget("intensity", source.name, isLight);
                    iProp.expressionEnabled = true;
                }
                if (cProp) {
                    cProp.expression = LDE_Core.Expressions.buildLiveTarget("color", source.name, isLight);
                    cProp.expressionEnabled = true;
                }

                record.source = source;
                record.mode = "live";
                return record;
            } catch (error) {
                try { this.unlink(layer, owner); } catch (restoreError) {}
                throw error;
            }
        },

        unlink: function(layer, owner) {
            var record = this.find(layer);
            if (!record) return false;
            if (owner && record.owner !== owner) throw new Error("Cannot restore a target owned by another row.");
            var errors = [];
            for (var i = record.entries.length - 1; i >= 0; i--) {
                var entry = record.entries[i];
                try {
                    if (entry.state) {
                        var prop = this.resolve(layer, entry.spec);
                        if (!prop) throw new Error("Original control is missing: " + entry.spec.name);
                        this.restoreProperty(prop, entry.state);
                    } else {
                        var effect = this.effect(layer, entry.spec.name, entry.spec.match);
                        if (effect) effect.remove();
                    }
                } catch (error) { errors.push(entry.spec.type + ": " + error.toString()); }
            }
            if (record.posState) {
                try {
                    var posProp = layer.property("ADBE Transform Group").property("ADBE Position");
                    if (posProp) this.restoreProperty(posProp, record.posState);
                    record.posState = null;
                    layer.comment = layer.comment.replace(BAKED_POS_TAG, "");
                } catch (posErr) { errors.push("position: " + posErr.toString()); }
            }
            if (record.poiState) {
                try {
                    var poiProp = layer.property("ADBE Transform Group").property("ADBE Anchor Point");
                    if (poiProp) this.restoreProperty(poiProp, record.poiState);
                    record.poiState = null;
                } catch (poiErr) { errors.push("poi: " + poiErr.toString()); }
            }
            if (errors.length) {
                record.mode = "restore-failed";
                throw new Error(errors.join("\n"));
            }
            for (i = 0; i < this.records.length; i++) {
                if (this.records[i] === record) { this.records.splice(i, 1); break; }
            }
            return true;
        },

        prepareBake: function(pairs) {
            for (var i = 0; i < pairs.length; i++) {
                var target = pairs[i].targetLayer;
                var record = this.find(target);
                if (!record) {
                    record = { layer: target, source: pairs[i].sourceNull, owner: pairs[i].owner, entries: this.snapshot(target), posState: null, poiState: null, mode: "captured" };
                    this.records.push(record);
                }
                if (record.mode === "restore-failed") throw new Error("Restore failed target before baking.");
                record.mode = "baking";

                var iProp = this.getTargetProp(record.layer, "intensity");
                var cProp = this.getTargetProp(record.layer, "color");
                if (iProp) {
                    iProp.expression = "";
                    while (iProp.numKeys) iProp.removeKey(iProp.numKeys);
                }
                if (cProp) {
                    cProp.expression = "";
                    while (cProp.numKeys) cProp.removeKey(cProp.numKeys);
                }

                if (pairs[i].bakePos) {
                    var posProp = target.property("ADBE Transform Group").property("ADBE Position");
                    if (posProp) {
                        record.posState = this.capture(posProp, target, false);
                        posProp.expression = "";
                        while (posProp.numKeys) posProp.removeKey(posProp.numKeys);
                        // Persists in the project so Restore Live still works after a restart.
                        if (target.comment.indexOf(BAKED_POS_TAG) === -1) target.comment += BAKED_POS_TAG;
                    }
                }
                if (pairs[i].bakePOI) {
                    var poiProp = target.property("ADBE Transform Group").property("ADBE Anchor Point");
                    if (poiProp) {
                        record.poiState = this.capture(poiProp, target, false);
                        poiProp.expression = "";
                        while (poiProp.numKeys) poiProp.removeKey(poiProp.numKeys);
                    }
                }
            }
        },

        restorePairs: function(pairs) {
            var errors = [];
            for (var i = 0; i < pairs.length; i++) {
                var pair = pairs[i];
                try {
                    this.unlink(pair.targetLayer, pair.owner);
                } catch (error) { errors.push(error.toString()); }
            }
            if (errors.length) throw new Error(errors.join(" | "));
        },

        restoreOwner: function(owner) {
            this.prune();
            var errors = [];
            for (var i = this.records.length - 1; i >= 0; i--) {
                var record = this.records[i];
                if (record.owner !== owner) continue;
                try { this.unlink(record.layer, owner); }
                catch (error) { errors.push(error.toString()); }
            }
            if (errors.length) throw new Error(errors.join(" | "));
        },

        completeBake: function(pairs) {
            for (var i = 0; i < pairs.length; i++) {
                var rec = this.find(pairs[i].targetLayer);
                if (rec) rec.mode = "baked";
            }
        }
    };

    function buildUI(thisObj) {
        var myPanel = (thisObj instanceof Panel) ? thisObj : new Window("palette", scriptName, undefined, {resizeable: true});
        if (!myPanel) return null;

        myPanel.minimumSize = [300, 200];
        myPanel.orientation = "column";
        myPanel.alignChildren = ["fill", "top"];
        myPanel.spacing = 6;
        myPanel.margins = 8;

        var tPanel = myPanel.add("tabbedpanel");
        tPanel.alignment = ["fill", "fill"];
        tPanel.alignChildren = ["fill", "top"];

        var tabCreate = tPanel.add("tab", undefined, "1 Create");
        var tabAdjust = tPanel.add("tab", undefined, "2 Adjust");
        var tabExport = tPanel.add("tab", undefined, "3 Export");

        tabCreate.orientation = "column"; tabCreate.alignChildren = ["fill", "top"]; tabCreate.spacing = 6; tabCreate.margins = 10;
        tabAdjust.orientation = "column"; tabAdjust.alignChildren = ["fill", "top"]; tabAdjust.spacing = 6; tabAdjust.margins = 10;
        tabExport.orientation = "column"; tabExport.alignChildren = ["fill", "top"]; tabExport.spacing = 6; tabExport.margins = 10;

        var state = {
            falloffIdxToEnum: { 0: 1, 1: 2, 2: 3 },
            falloffEnumToIdx: { 1: 0, 2: 1, 3: 2 },
            _presetSuspendedHandlers: [],
            lastCompId: -1
        };

        var gridSpecs = [
            { cols: 1, rows: 1 }, { cols: 2, rows: 2 }, { cols: 3, rows: 3 },
            { cols: 3, rows: 1 }, { cols: 1, rows: 3 }, { cols: 4, rows: 2 }
        ];
        state.gridSpecs = gridSpecs;

        // --- LAYOUT HELPERS ---
        function relayoutPanel() {
            myPanel.layout.layout(true);
            myPanel.layout.resize();
        }

        function addRow(parent) {
            var row = parent.add("group");
            row.orientation = "row";
            row.alignment = ["fill", "top"];
            row.alignChildren = ["left", "center"];
            row.spacing = 6;
            return row;
        }

        function addColumn(parent) {
            var col = parent.add("group");
            col.orientation = "column";
            col.alignment = ["fill", "top"];
            col.alignChildren = ["fill", "top"];
            col.spacing = 6;
            return col;
        }

        function addLabel(parent, text, characters) {
            var lbl = parent.add("statictext", undefined, text);
            if (characters) lbl.characters = characters;
            return lbl;
        }

        function addLabeledDropdown(parent, text, items) {
            var row = addRow(parent);
            addLabel(row, text, 6);
            var dd = row.add("dropdownlist", undefined, items);
            dd.alignment = ["fill", "center"];
            if (items.length > 0) dd.selection = 0;
            return dd;
        }

        function addButtonRow(parent, labels) {
            var row = addRow(parent);
            row.alignChildren = ["fill", "center"];
            row.spacing = 4;
            var buttons = [];
            for (var i = 0; i < labels.length; i++) buttons.push(row.add("button", undefined, labels[i]));
            return { row: row, buttons: buttons };
        }

        function addField(row, text, value, characters) {
            addLabel(row, text);
            var fld = row.add("edittext", undefined, value);
            fld.characters = characters;
            return fld;
        }

        function addSlider(parent, text, value, min, max, characters) {
            addLabel(parent, text);
            var row = addRow(parent);
            var sld = row.add("slider", undefined, value, min, max);
            sld.alignment = ["fill", "center"];
            var fld = row.add("edittext", undefined, String(value));
            fld.characters = characters;
            return { row: row, sld: sld, fld: fld };
        }

        // Collapsed sections keep less common settings out of the way until they are needed.
        function addSection(parent, title) {
            var header = parent.add("button", undefined, "\u25B8  " + title);
            header.alignment = ["fill", "top"];
            var body = addColumn(parent);
            body.margins = [6, 0, 0, 4];
            body.visible = false;
            body.maximumSize.height = 0;
            header.onClick = function() {
                var open = !body.visible;
                body.visible = open;
                body.maximumSize.height = open ? 10000 : 0;
                header.text = (open ? "\u25BE  " : "\u25B8  ") + title;
                relayoutPanel();
            };
            return body;
        }

        // --- TAB 1: CREATE ---
        state.lblFootage = tabCreate.add("statictext", undefined, "Select a footage layer in the timeline.", {truncate: "end"});
        state.lblFootage.alignment = ["fill", "top"];

        var gName = addRow(tabCreate);
        addLabel(gName, "Name", 6);
        state.fldName = gName.add("edittext", undefined, "LDE Point");
        state.fldName.alignment = ["fill", "center"];

        state.ddGrid = addLabeledDropdown(tabCreate, "Lights", [
            "1 light (center)", "4 lights (2\u00D72 grid)", "9 lights (3\u00D73 grid)",
            "3 lights (row)", "3 lights (column)", "8 lights (4\u00D72 grid)"
        ]);
        state.ddLightType = addLabeledDropdown(tabCreate, "Type", ["Point", "Spot"]);

        state.btnSetup = tabCreate.add("button", undefined, "Create lights");
        state.btnSetup.helpTip = "Creates lights that take their color from the selected footage layer.";

        var secOptions = addSection(tabCreate, "Options");
        var gSize = addRow(secOptions);
        state.fldW = addField(gSize, "Sample width", "50", 4);
        state.fldH = addField(gSize, "Height", "50", 4);
        addLabel(gSize, "px");
        state.chkFollowXY = secOptions.add("checkbox", undefined, "Follow sample point");
        state.chkFollowXY.value = true;
        state.chkFollowXY.helpTip = "The light moves with the point that samples the footage.";
        state.chkLookAt = secOptions.add("checkbox", undefined, "Aim at a target");
        state.chkLookAt.value = false;
        state.chkLookAt.helpTip = "Adds a target layer that a spot light points at.";

        state.ddLightType.onChange = function() {
            if (state.ddLightType.selection && state.ddLightType.selection.index === 1) {
                state.chkLookAt.value = true;
            }
        };

        addLabel(tabCreate, "Your lights");
        state.lstPoints = tabCreate.add("listbox", undefined, [], {multiselect: false});
        state.lstPoints.alignment = ["fill", "fill"];
        state.lstPoints.minimumSize.height = 90;

        var rigButtons = addButtonRow(tabCreate, ["Duplicate", "Delete"]);
        state.btnDuplicate = rigButtons.buttons[0];
        state.btnDeletePt  = rigButtons.buttons[1];

        var secTools = addSection(tabCreate, "Light tools");
        var gSearch = addRow(secTools);
        gSearch.spacing = 4;
        addLabel(gSearch, "Filter");
        state.fldSearch = gSearch.add("edittext", undefined, "");
        state.fldSearch.alignment = ["fill", "center"];
        state.btnClearSearch = gSearch.add("button", undefined, "\u2715");
        state.btnClearSearch.maximumSize.width = 24;

        addLabel(secTools, "Select in timeline");
        var selectButtons = addButtonRow(secTools, ["Sample point", "Light", "Target"]);
        state.gSelectBar   = selectButtons.row;
        state.btnSelNull   = selectButtons.buttons[0];
        state.btnSelLight  = selectButtons.buttons[1];
        state.btnSelTarget = selectButtons.buttons[2];

        var toolButtons = addButtonRow(secTools, ["Refresh list", "Delete all"]);
        state.btnRefresh   = toolButtons.buttons[0];
        state.btnDeleteAll = toolButtons.buttons[1];

        // --- TAB 2: ADJUST ---
        state.ddActiveRig = addLabeledDropdown(tabAdjust, "Light", []);
        state.ddApplyTo = addLabeledDropdown(tabAdjust, "Change", ["This light", "All lights"]);

        state.pSettings = addColumn(tabAdjust);

        var multCtl = addSlider(state.pSettings, "Brightness", 150, 0, 500, 4);
        state.sldMult = multCtl.sld; state.fldMult = multCtl.fld;
        var satCtl = addSlider(state.pSettings, "Saturation", 100, 0, 300, 4);
        state.sldSat = satCtl.sld; state.fldSat = satCtl.fld;

        state.pPosSettings = addColumn(state.pSettings);
        var zCtl = addSlider(state.pPosSettings, "Distance from footage", -250, -2000, 2000, 5);
        state.sldZDepth = zCtl.sld; state.fldZDepth = zCtl.fld;
        state.chkStep4FollowXY = state.pPosSettings.add("checkbox", undefined, "Follow sample point");
        state.chkStep4FollowXY.value = true;
        state.chkStep4FollowXY.helpTip = "The light moves with the point that samples the footage.";

        var secPosition = addSection(state.pPosSettings, "Position offset");
        state.btnSnapLight = secPosition.add("button", undefined, "Snap to sample point");
        var xCtl = addSlider(secPosition, "Left and right", 0, -1500, 1500, 5);
        state.gXOff = xCtl.row; state.sldXOff = xCtl.sld; state.fldXOff = xCtl.fld;
        var yCtl = addSlider(secPosition, "Up and down", 0, -1500, 1500, 5);
        state.gYOff = yCtl.row; state.sldYOff = yCtl.sld; state.fldYOff = yCtl.fld;

        var secSampling = addSection(state.pSettings, "Sampling");
        var gZoneEdit = addRow(secSampling);
        state.fldZoneW = addField(gZoneEdit, "Sample width", "50", 4);
        state.fldZoneH = addField(gZoneEdit, "Height", "50", 4);
        var gSO = addRow(secSampling);
        state.fldSmooth = addField(gSO, "Smooth", "0", 3);
        state.fldSmooth.helpTip = "Averages the color over this many frames before and after, to reduce flicker.";
        state.fldOffset = addField(gSO, "Offset", "0", 3);
        state.fldOffset.helpTip = "Samples the footage this many frames earlier (positive) or later (negative).";
        addLabel(gSO, "frames");
        var gBW = addRow(secSampling);
        state.fldBP = addField(gBW, "Black %", "0", 3);
        state.fldBP.helpTip = "Footage at or below this brightness turns the light off.";
        state.fldWP = addField(gBW, "White %", "100", 3);
        state.fldWP.helpTip = "Footage at or above this brightness gives the full light level.";
        var alphaCtl = addSlider(secSampling, "Ignore transparency %", 0, 0, 100, 4);
        state.sldAlpha = alphaCtl.sld; state.fldAlpha = alphaCtl.fld;

        var secFalloff = addSection(state.pSettings, "Falloff and cone");
        state.ddFalloff = addLabeledDropdown(secFalloff, "Falloff", ["None", "Smooth", "Inverse square"]);
        state.ddFalloff.selection = 1;
        var gFalloffVals = addRow(secFalloff);
        state.fldFallRadius = addField(gFalloffVals, "Radius", "500", 5);
        state.fldFallDist = addField(gFalloffVals, "Distance", "500", 5);
        state.gSpotVals = addRow(secFalloff);
        state.fldConeAngle = addField(state.gSpotVals, "Cone \u00B0", "45", 4);
        state.fldConeFeather = addField(state.gSpotVals, "Feather %", "50", 4);

        state.btnApplyAllRigs = tabAdjust.add("button", undefined, "Copy settings to all lights");

        // --- TAB 3: EXPORT ---
        state.ddRange = addLabeledDropdown(tabExport, "Frames", ["Full comp", "Work area"]);
        state.chkIncludeFootage = tabExport.add("checkbox", undefined, "Include footage for Blender");
        state.chkIncludeFootage.value = true;
        state.chkIncludeFootage.helpTip = "Blender puts your footage file on a plane, cut and timed the same as in this comp.";

        var gSwatchRow = addRow(tabExport);
        gSwatchRow.spacing = 8;
        state.swatchCanvas = gSwatchRow.add("panel", undefined, "");
        state.swatchCanvas.minimumSize = [42, 32];
        state.swatchCanvas.preferredSize = [42, 32];
        state.currentSwatchRGB = [0.15, 0.15, 0.15];

        state.swatchCanvas.onDraw = function() {
            var g = this.graphics;
            var r = Math.max(0, Math.min(1, state.currentSwatchRGB[0]));
            var gr = Math.max(0, Math.min(1, state.currentSwatchRGB[1]));
            var b = Math.max(0, Math.min(1, state.currentSwatchRGB[2]));
            var brush = g.newBrush(g.BrushType.SOLID_COLOR, [r, gr, b, 1]);
            var pen = g.newPen(g.PenType.SOLID_COLOR, [0.85, 0.85, 0.85, 1], 1);
            g.newPath(); g.rectPath(0, 0, this.size[0], this.size[1]); g.fillPath(brush); g.strokePath(pen);
        };

        var gSwatchLabels = addColumn(gSwatchRow);
        gSwatchLabels.spacing = 1;
        state.lblSwatchHex = gSwatchLabels.add("statictext", undefined, "HEX: #262626  |  RGB: (38, 38, 38)");
        state.lblSwatchInt = gSwatchLabels.add("statictext", undefined, "Brightness: 0.0  |  Luma: 0.000");

        state.btnExport = tabExport.add("button", undefined, "Export for Blender");

        addLabel(tabExport, "Stay in After Effects");
        var bakeButtons = addButtonRow(tabExport, ["Bake", "Restore"]);
        state.btnBake = bakeButtons.buttons[0];
        state.btnBake.helpTip = "Turns live links into keyframes.";
        state.btnRestore = bakeButtons.buttons[1];
        state.btnRestore.helpTip = "Turns baked lights back into live links.";

        var secColors = addSection(tabExport, "Colors of all lights");
        state.btnPreview = secColors.add("button", undefined, "Update colors");
        state.previewList = secColors.add("listbox", undefined, [], {multiselect: false});
        state.previewList.minimumSize.height = 65;

        var secBake = addSection(tabExport, "Bake options");
        var gOptimize = addRow(secBake);
        state.chkSimplify = gOptimize.add("checkbox", undefined, "Reduce keyframes");
        state.chkSimplify.value = true;
        state.fldTolerance = addField(gOptimize, "Tolerance", "0.01", 4);
        state.chkNoTimeout = secBake.add("checkbox", undefined, "Keep reducing however long it takes");
        state.chkNoTimeout.value = false;

        var secImport = addSection(tabExport, "Import JSON");
        state.ddImportMode = addLabeledDropdown(secImport, "Import as", ["Keyframes", "Live linked lights"]);
        state.btnImportJSON = secImport.add("button", undefined, "Choose file and import");

        var secLinks = addSection(tabExport, "Link to other layers");
        state.pLinkRows = addColumn(secLinks);
        state.pLinkRows.spacing = 3;
        state.btnAddRow = secLinks.add("button", undefined, "Add link");

        var secPresets = addSection(tabExport, "Presets");
        var presetButtons = addButtonRow(secPresets, ["Save preset", "Load preset"]);
        state.btnSavePreset = presetButtons.buttons[0];
        state.btnLoadPreset = presetButtons.buttons[1];

        // --- FOOTER ---
        state.progressBar = myPanel.add("progressbar", undefined, 0, 100);
        state.progressBar.preferredSize.height = 5;

        var gFooter = myPanel.add("group");
        gFooter.orientation = "row";
        gFooter.alignChildren = ["fill", "center"];
        state.lblStatus = gFooter.add("statictext", undefined, "Ready.", {truncate: "end"});
        state.lblStatus.alignment = ["fill", "center"];
        state.btnAbout = gFooter.add("button", undefined, "About");
        state.btnAbout.maximumSize.width = 55;

        tPanel.selection = tabCreate;
        myPanel.onResizing = myPanel.onResize = function() { this.layout.resize(); };

        // --- ACCESSORS ---
        function getXOff()        { var v = parseFloat(state.fldXOff.text);        return (!isFinite(v))          ? 0    : v; }
        function getYOff()        { var v = parseFloat(state.fldYOff.text);        return (!isFinite(v))          ? 0    : v; }
        function getZDepth()      { var v = parseFloat(state.fldZDepth.text);      return (!isFinite(v))          ? -250 : v; }
        function getMult()        { var v = parseFloat(state.fldMult.text);        return (!isFinite(v) || v < 0) ? 150  : v; }
        function getSat()         { var v = parseFloat(state.fldSat.text);         return (!isFinite(v) || v < 0) ? 100  : v; }
        function getAlpha()       { var v = parseFloat(state.fldAlpha.text);       return (!isFinite(v) || v < 0) ? 0    : Math.min(100, v); }
        function getZoneW()       { var v = parseFloat(state.fldZoneW.text);       return (!isFinite(v) || v < 1) ? 50   : v; }
        function getZoneH()       { var v = parseFloat(state.fldZoneH.text);       return (!isFinite(v) || v < 1) ? 50   : v; }
        function getSmooth()      { var v = parseInt(state.fldSmooth.text, 10);    return (!isFinite(v) || v < 0) ? 0    : v; }
        function getOffset()      { var v = parseInt(state.fldOffset.text, 10);    return (!isFinite(v))          ? 0    : v; }
        function getBP()          { var v = parseFloat(state.fldBP.text);          return (!isFinite(v) || v < 0) ? 0    : v; }
        function getWP()          {
            var v = parseFloat(state.fldWP.text);
            if (!isFinite(v)) v = 100;
            var bp = getBP();
            return (v <= bp) ? bp + 1 : v;
        }
        function getFallRadius()  { var v = parseFloat(state.fldFallRadius.text);  return (!isFinite(v) || v < 0) ? 500  : v; }
        function getFallDist()    { var v = parseFloat(state.fldFallDist.text);    return (!isFinite(v) || v < 0) ? 500  : v; }
        function getConeAngle()   { var v = parseFloat(state.fldConeAngle.text);   return (!isFinite(v) || v < 1) ? 45   : Math.min(180, v); }
        function getConeFeather() { var v = parseFloat(state.fldConeFeather.text); return (!isFinite(v) || v < 0) ? 50   : Math.min(100, v); }
        function getTolerance()   { var v = parseFloat(state.fldTolerance.text);   return (!isFinite(v) || v < 0) ? 0.01 : v; }

        function getActiveNullLayer() {
            if (state.lstPoints.selection && isValidLayer(state.lstPoints.selection.ldeLayer)) {
                return state.lstPoints.selection.ldeLayer;
            }
            if (state.ddActiveRig.selection && isValidLayer(state.ddActiveRig.selection.ldeLayer)) {
                return state.ddActiveRig.selection.ldeLayer;
            }
            return null;
        }

        function getTargetNullLayersForEdit() {
            var active = getActiveNullLayer();
            if (!active) return [];
            if (isAllLightsMode() && active.containingComp) {
                return getSamplePoints(active.containingComp);
            }
            return [active];
        }

        function suspendPresetHandlers() {
            state._presetSuspendedHandlers = [];
            var fields = [
                "sldXOff","fldXOff","sldYOff","fldYOff","sldZDepth","fldZDepth",
                "sldMult","fldMult","sldSat","fldSat","sldAlpha","fldAlpha",
                "fldZoneW","fldZoneH","fldSmooth","fldOffset","fldBP","fldWP",
                "ddFalloff","fldFallRadius","fldFallDist","fldConeAngle","fldConeFeather"
            ];
            for (var i = 0; i < fields.length; i++) {
                var field = state[fields[i]];
                if (field && field.onChange) {
                    state._presetSuspendedHandlers.push({ field: field, fn: field.onChange });
                    field.onChange = null;
                }
            }
        }

        function resumePresetHandlers() {
            for (var i = 0; i < state._presetSuspendedHandlers.length; i++) {
                var h = state._presetSuspendedHandlers[i];
                h.field.onChange = h.fn;
            }
            state._presetSuspendedHandlers = [];
        }

        function isAllLightsMode() {
            return Boolean(state.ddApplyTo.selection && state.ddApplyTo.selection.index === 1);
        }

        state.ddApplyTo.onChange = function() {
            var isGanged = isAllLightsMode();
            state.gXOff.enabled = !isGanged;
            state.gYOff.enabled = !isGanged;
            logStatus(state.lblStatus, isGanged ? "Changes now apply to all lights." : "Changes now apply to this light.", false);
        };

        state.btnAbout.onClick = function() {
            var aboutWin = new Window("dialog", "About " + scriptName);
            aboutWin.orientation = "column";
            aboutWin.alignChildren = ["center", "top"];
            aboutWin.spacing = 10;
            aboutWin.margins = 16;
            var title = aboutWin.add("statictext", undefined, scriptName + " v" + scriptVersion);
            title.graphics.font = ScriptUI.newFont("Tahoma", "Bold", 15);
            aboutWin.add("statictext", undefined, "Created by Graph Team");
            var emailText = aboutWin.add("edittext", undefined, "graph.support@gmail.com", {readonly: true});
            emailText.characters = 25;
            var btnClose = aboutWin.add("button", undefined, "Close");
            btnClose.onClick = function() { aboutWin.close(); };
            aboutWin.center();
            aboutWin.show();
        };

        // --- QUICK SELECT ---
        state.btnSelNull.onClick = function() {
            var nullLyr = getActiveNullLayer();
            if (!nullLyr) return;
            selectOnlyLayer(nullLyr.containingComp, nullLyr);
            logStatus(state.lblStatus, "Selected: " + nullLyr.name, false);
        };

        state.btnSelLight.onClick = function() {
            var nullLyr = getActiveNullLayer();
            if (!nullLyr) return;
            var lightLyr = getRigLightLayer(nullLyr.containingComp, nullLyr);
            if (selectOnlyLayer(nullLyr.containingComp, lightLyr)) {
                logStatus(state.lblStatus, "Selected: " + lightLyr.name, false);
            } else {
                logStatus(state.lblStatus, "This light's layer is missing.", true);
            }
        };

        state.btnSelTarget.onClick = function() {
            var nullLyr = getActiveNullLayer();
            if (!nullLyr) return;
            var targetLyr = getRigTargetLayer(nullLyr.containingComp, nullLyr);
            if (selectOnlyLayer(nullLyr.containingComp, targetLyr)) {
                logStatus(state.lblStatus, "Selected: " + targetLyr.name, false);
            } else {
                logStatus(state.lblStatus, "This light has no target.", true);
            }
        };

        // --- DELETE & DUPLICATE ---
        function removeSingleRigLayers(comp, sourceNull) {
            if (!isValidLayer(sourceNull)) return;
            var zoneLyr = getRigZoneLayer(comp, sourceNull);
            var lightLyr = getRigLightLayer(comp, sourceNull);
            var targetLyr = getRigTargetLayer(comp, sourceNull);
            if (isValidLayer(zoneLyr)) { zoneLyr.locked = false; zoneLyr.remove(); }
            if (isValidLayer(lightLyr)) { lightLyr.locked = false; lightLyr.remove(); }
            if (isValidLayer(targetLyr)) { targetLyr.locked = false; targetLyr.remove(); }
            sourceNull.locked = false;
            sourceNull.remove();
        }

        function duplicateSingleRig(comp, source) {
            if (!isValidLayer(source)) return null;
            var newBaseName = uniqueName(comp, getDisplayRigName(source));
            var nullName = newBaseName + " Data";
            var targetName = newBaseName + " Target";
            var zoneName = newBaseName + " Zone";
            var rigId = nextRigId();
            var offset = 60;

            var sourceLight  = getRigLightLayer(comp, source);
            var sourceTarget = getRigTargetLayer(comp, source);

            var srcLayerCtrl = getEffectProp(source, "LDE_Source_Layer", "ADBE Layer Control-0001");
            var origFootageLayer = (srcLayerCtrl && srcLayerCtrl.value > 0 && srcLayerCtrl.value <= comp.numLayers)
                ? comp.layer(srcLayerCtrl.value)
                : null;

            var pW = getEffectProp(source, "LDE_Sample_Width", "ADBE Slider Control-0001");
            var pH = getEffectProp(source, "LDE_Sample_Height", "ADBE Slider Control-0001");
            var pMult = getEffectProp(source, "LDE_Intensity_Mult", "ADBE Slider Control-0001");
            var pSat = getEffectProp(source, "LDE_Saturation", "ADBE Slider Control-0001");
            var pAlpha = getEffectProp(source, "LDE_Alpha_Weight", "ADBE Slider Control-0001");
            var pSmooth = getEffectProp(source, "LDE_Smooth", "ADBE Slider Control-0001");
            var pOffset = getEffectProp(source, "LDE_Offset", "ADBE Slider Control-0001");
            var pBP = getEffectProp(source, "LDE_Black_Point", "ADBE Slider Control-0001");
            var pWP = getEffectProp(source, "LDE_White_Point", "ADBE Slider Control-0001");

            var srcPos = source.property("ADBE Transform Group").property("ADBE Position").value;
            var srcX = srcPos[0] + offset;
            var srcY = srcPos[1] + offset;
            var srcZ = srcPos.length > 2 ? srcPos[2] : 0;

            var nullCtrl = comp.layers.addNull();
            applyLayerAndSourceName(nullCtrl, nullName);
            nullCtrl.comment = "LDE_DATA|" + rigId;
            nullCtrl.label = 10;
            var nullCenter = [nullCtrl.width / 2, nullCtrl.height / 2, 0];
            nullCtrl.property("ADBE Transform Group").property("ADBE Anchor Point").setValue(nullCenter);
            nullCtrl.property("ADBE Transform Group").property("ADBE Position").setValue([srcX, srcY, srcZ]);

            var targetCtrl = null;
            if (isValidLayer(sourceTarget)) {
                targetCtrl = comp.layers.addNull();
                applyLayerAndSourceName(targetCtrl, targetName);
                targetCtrl.comment = "LDE_TARGET|" + rigId;
                targetCtrl.label = 9;
                targetCtrl.threeDLayer = true;
                var srcTgtPos = sourceTarget.property("ADBE Transform Group").property("ADBE Position").value;
                targetCtrl.property("ADBE Transform Group").property("ADBE Anchor Point").setValue(nullCenter);
                targetCtrl.property("ADBE Transform Group").property("ADBE Position").setValue(
                    [srcTgtPos[0] + offset, srcTgtPos[1] + offset, srcTgtPos.length > 2 ? srcTgtPos[2] : 0]
                );
            }

            var shapeLyr = comp.layers.addShape();
            shapeLyr.name = zoneName;
            shapeLyr.comment = "LDE_ZONE|" + rigId;
            shapeLyr.label = 10;
            shapeLyr.guideLayer = true;
            shapeLyr.parent = nullCtrl;
            shapeLyr.property("ADBE Transform Group").property("ADBE Position").setValue([nullCtrl.width / 2, nullCtrl.height / 2]);

            var newLightType = isValidLayer(sourceLight) ? sourceLight.lightType : LightType.POINT;
            var lightLyr = comp.layers.addLight(newBaseName, [comp.width / 2, comp.height / 2]);
            lightLyr.lightType = newLightType;
            lightLyr.comment = "LDE_LIGHT|" + rigId;
            lightLyr.label = 10;

            var currentFootageIdx = isValidLayer(origFootageLayer) ? origFootageLayer.index : 0;
            addControlEffect(nullCtrl, "ADBE Slider Control", "LDE_Sample_Width", "ADBE Slider Control-0001", pW ? pW.value : getZoneW());
            addControlEffect(nullCtrl, "ADBE Slider Control", "LDE_Sample_Height", "ADBE Slider Control-0001", pH ? pH.value : getZoneH());
            addControlEffect(nullCtrl, "ADBE Layer Control", "LDE_Source_Layer", "ADBE Layer Control-0001", currentFootageIdx);
            addControlEffect(nullCtrl, "ADBE Slider Control", "LDE_Intensity_Mult", "ADBE Slider Control-0001", pMult ? pMult.value : getMult());
            addControlEffect(nullCtrl, "ADBE Slider Control", "LDE_Saturation", "ADBE Slider Control-0001", pSat ? pSat.value : getSat());
            addControlEffect(nullCtrl, "ADBE Slider Control", "LDE_Alpha_Weight", "ADBE Slider Control-0001", pAlpha ? pAlpha.value : getAlpha());
            addControlEffect(nullCtrl, "ADBE Slider Control", "LDE_Smooth", "ADBE Slider Control-0001", pSmooth ? pSmooth.value : getSmooth());
            addControlEffect(nullCtrl, "ADBE Slider Control", "LDE_Offset", "ADBE Slider Control-0001", pOffset ? pOffset.value : getOffset());
            addControlEffect(nullCtrl, "ADBE Slider Control", "LDE_Black_Point", "ADBE Slider Control-0001", pBP ? pBP.value : getBP());
            addControlEffect(nullCtrl, "ADBE Slider Control", "LDE_White_Point", "ADBE Slider Control-0001", pWP ? pWP.value : getWP());

            var colorFx = addControlEffect(nullCtrl, "ADBE Color Control", "LDE_Raw_RGB", "ADBE Color Control-0001", [0, 0, 0, 1]);
            colorFx.property("ADBE Color Control-0001").expression = LDE_Core.Expressions.buildRawRGB();

            var intFx = addControlEffect(nullCtrl, "ADBE Slider Control", "LDE_Intensity_Output", "ADBE Slider Control-0001", 0);
            intFx.property("ADBE Slider Control-0001").expression = LDE_Core.Expressions.buildIntensity();

            buildGuideZoneGeometry(shapeLyr);

            if (isValidLayer(sourceLight)) {
                var srcOpts = sourceLight.property("ADBE Light Options Group");
                var dstOpts = lightLyr.property("ADBE Light Options Group");
                if (srcOpts && dstOpts) {
                    var optNames = [
                        "ADBE Light Falloff Type", "ADBE Light Falloff Start", "ADBE Light Falloff Distance",
                        "ADBE Light Cone Angle", "ADBE Light Cone Feather"
                    ];
                    for (var o = 0; o < optNames.length; o++) {
                        try {
                            var sp = srcOpts.property(optNames[o]);
                            var dp = dstOpts.property(optNames[o]);
                            if (sp && dp) dp.setValue(sp.value);
                        } catch (e) {}
                    }
                }
            }

            var posProp = lightLyr.property("ADBE Transform Group").property("ADBE Position");
            if (isValidLayer(sourceLight)) {
                var srcLightPosProp = sourceLight.property("ADBE Transform Group").property("ADBE Position");
                var rawLightPos = srcLightPosProp.valueAtTime(comp.time, true);
                if (isLightFollowingNull(sourceLight)) {
                    posProp.setValue([rawLightPos[0], rawLightPos[1], rawLightPos.length > 2 ? rawLightPos[2] : getZDepth()]);
                    posProp.expression = LDE_Core.Expressions.buildLightPositionFollow(nullCtrl.name);
                } else {
                    var worldPos = srcLightPosProp.valueAtTime(comp.time, false);
                    posProp.setValue([worldPos[0] + offset, worldPos[1] + offset, worldPos.length > 2 ? worldPos[2] : getZDepth()]);
                }
            } else {
                posProp.setValue([comp.width / 2, comp.height / 2, getZDepth()]);
                posProp.expression = LDE_Core.Expressions.buildLightPositionFollow(nullCtrl.name);
            }

            if (targetCtrl && newLightType === LightType.SPOT) {
                var poiProp = lightLyr.property("ADBE Transform Group").property("ADBE Anchor Point");
                if (poiProp) poiProp.expression = LDE_Core.Expressions.buildPointOfInterestFollow(targetCtrl.name);
            }

            LDE_LinkManager.link(lightLyr, nullCtrl, "System_AutoRig", rigId);
            return nullCtrl;
        }

        state.btnDeletePt.onClick = function() {
            var comp = app.project ? app.project.activeItem : null;
            if (!comp || !(comp instanceof CompItem)) return;
            var source = getActiveNullLayer();
            if (!source) { logStatus(state.lblStatus, "Select a light first.", true); return; }
            app.beginUndoGroup(scriptName + " - Delete Rig");
            try {
                var baseName = getDisplayRigName(source);
                removeSingleRigLayers(comp, source);
                refreshUI(comp);
                logStatus(state.lblStatus, "Deleted: " + baseName, false);
            } catch (e) {
                logStatus(state.lblStatus, "Couldn't delete this light: " + e.message, true);
            } finally { app.endUndoGroup(); }
        };

        state.btnDuplicate.onClick = function() {
            var comp = app.project ? app.project.activeItem : null;
            if (!comp || !(comp instanceof CompItem)) return;
            var source = getActiveNullLayer();
            if (!source) { logStatus(state.lblStatus, "Select a light first.", true); return; }
            app.beginUndoGroup(scriptName + " - Duplicate Rig");
            try {
                var newNull = duplicateSingleRig(comp, source);
                if (newNull) {
                    state.fldSearch.text = "";
                    selectOnlyLayer(comp, newNull);
                    refreshUI(comp);
                    logStatus(state.lblStatus, "Duplicated: " + getDisplayRigName(newNull), false);
                } else {
                    logStatus(state.lblStatus, "Couldn't duplicate this light. Try again.", true);
                }
            } catch (e) {
                logStatus(state.lblStatus, "Couldn't duplicate this light: " + e.message, true);
            } finally { app.endUndoGroup(); }
        };

        state.btnDeleteAll.onClick = function() {
            var comp = app.project ? app.project.activeItem : null;
            if (!comp || !(comp instanceof CompItem)) return;
            var pts = getSamplePoints(comp);
            if (pts.length === 0) return;
            if (!confirm("Delete all " + pts.length + " lights in this composition? You can undo this with Edit > Undo.")) return;
            app.beginUndoGroup(scriptName + " - Clear All Rigs");
            try {
                for (var p = 0; p < pts.length; p++) removeSingleRigLayers(comp, pts[p]);
                refreshUI(comp);
                state.previewList.removeAll();
                logStatus(state.lblStatus, "All lights deleted.", false);
            } catch (e) {
                logStatus(state.lblStatus, "Couldn't delete all lights: " + e.message, true);
            } finally { app.endUndoGroup(); }
        };

        function updateSwatchDisplay(liteData) {
            if (!liteData) return;
            state.currentSwatchRGB = [liteData.rgb[0], liteData.rgb[1], liteData.rgb[2]];
            var r255 = Math.round(state.currentSwatchRGB[0] * 255);
            var g255 = Math.round(state.currentSwatchRGB[1] * 255);
            var b255 = Math.round(state.currentSwatchRGB[2] * 255);
            state.lblSwatchHex.text = "HEX: " + rgbToHex(state.currentSwatchRGB[0], state.currentSwatchRGB[1], state.currentSwatchRGB[2]) + "  |  RGB: (" + r255 + ", " + g255 + ", " + b255 + ")";
            state.lblSwatchInt.text = "Brightness: " + liteData.intensity.toFixed(1) + "%  |  Luma: " + liteData.luma.toFixed(3);
            state.swatchCanvas.visible = false;
            state.swatchCanvas.visible = true;
        }

        state.previewList.onChange = function() {
            if (state.previewList.selection && state.previewList.selection.ldeLiteData) {
                updateSwatchDisplay(state.previewList.selection.ldeLiteData);
            }
        };

        // --- FOLLOW X/Y TOGGLE ---
        state.chkStep4FollowXY.onClick = function() {
            var targets = getTargetNullLayersForEdit();
            if (targets.length === 0) return;
            app.beginUndoGroup("LDE - Toggle Light Follow X/Y");
            try {
                for (var i = 0; i < targets.length; i++) {
                    var nullLyr = targets[i];
                    var comp = nullLyr.containingComp;
                    var lightLyr = getRigLightLayer(comp, nullLyr);
                    if (!isValidLayer(lightLyr)) continue;
                    var posProp = lightLyr.property("ADBE Transform Group").property("ADBE Position");
                    var nullPosProp = nullLyr.property("ADBE Transform Group").property("ADBE Position");
                    var curLightWorld = posProp.valueAtTime(comp.time, false);
                    var curNullWorld = nullPosProp.valueAtTime(comp.time, false);
                    if (state.chkStep4FollowXY.value) {
                        var offsetVal = [
                            (comp.width / 2) + (curLightWorld[0] - curNullWorld[0]),
                            (comp.height / 2) + (curLightWorld[1] - curNullWorld[1]),
                            curLightWorld[2]
                        ];
                        if (posProp.numKeys === 0) posProp.setValue(offsetVal);
                        else posProp.setValueAtTime(comp.time, offsetVal);
                        posProp.expression = LDE_Core.Expressions.buildLightPositionFollow(nullLyr.name);
                    } else {
                        posProp.expression = "";
                        if (posProp.numKeys === 0) posProp.setValue(curLightWorld);
                        else posProp.setValueAtTime(comp.time, curLightWorld);
                    }
                }
                logStatus(state.lblStatus, state.chkStep4FollowXY.value ? "Light now follows its sample point." : "Light no longer follows its sample point.", false);
            } catch (e) {
                logStatus(state.lblStatus, "Couldn't change the light's position: " + e.message, true);
            } finally { app.endUndoGroup(); }
        };

        state.btnSnapLight.onClick = function() {
            var targets = getTargetNullLayersForEdit();
            if (targets.length === 0) return;
            app.beginUndoGroup("LDE - Snap Light(s) to Null");
            try {
                state.sldXOff.value = 0; state.fldXOff.text = "0";
                state.sldYOff.value = 0; state.fldYOff.text = "0";
                for (var i = 0; i < targets.length; i++) {
                    var nullLyr = targets[i];
                    var lightLyr = getRigLightLayer(nullLyr.containingComp, nullLyr);
                    if (isValidLayer(lightLyr)) setLightXYOffsets(nullLyr, lightLyr, 0, 0);
                }
                logStatus(state.lblStatus, "Light moved to its sample point.", false);
            } catch (e) {
                logStatus(state.lblStatus, "Couldn't move the light: " + e.message, true);
            } finally { app.endUndoGroup(); }
        };

        function pushXYOffsetsToTargets() {
            if (state._isSyncingUI) return;
            var active = getActiveNullLayer();
            if (!active) return;
            var lightLyr = getRigLightLayer(active.containingComp, active);
            if (isValidLayer(lightLyr)) setLightXYOffsets(active, lightLyr, getXOff(), getYOff());
        }

        function pushZDepthToTargets() {
            if (state._isSyncingUI) return;
            var targets = getTargetNullLayersForEdit();
            var zVal = getZDepth();
            for (var i = 0; i < targets.length; i++) {
                var nullLyr = targets[i];
                var lightLyr = getRigLightLayer(nullLyr.containingComp, nullLyr);
                if (isValidLayer(lightLyr)) setLightZDepthOnly(lightLyr, zVal);
            }
        }

        state.sldXOff.onChanging = function() { state.fldXOff.text = Math.round(state.sldXOff.value).toString(); };
        state.sldXOff.onChange = function() {
            state.fldXOff.text = Math.round(state.sldXOff.value).toString();
            app.beginUndoGroup("LDE \u2013 X Offset");
            try { pushXYOffsetsToTargets(); } finally { app.endUndoGroup(); }
        };
        state.fldXOff.onChange = function() {
            var v = parseFloat(state.fldXOff.text);
            if (isFinite(v)) state.sldXOff.value = Math.max(-1500, Math.min(1500, v));
            app.beginUndoGroup("LDE \u2013 X Offset");
            try { pushXYOffsetsToTargets(); } finally { app.endUndoGroup(); }
        };

        state.sldYOff.onChanging = function() { state.fldYOff.text = Math.round(state.sldYOff.value).toString(); };
        state.sldYOff.onChange = function() {
            state.fldYOff.text = Math.round(state.sldYOff.value).toString();
            app.beginUndoGroup("LDE \u2013 Y Offset");
            try { pushXYOffsetsToTargets(); } finally { app.endUndoGroup(); }
        };
        state.fldYOff.onChange = function() {
            var v = parseFloat(state.fldYOff.text);
            if (isFinite(v)) state.sldYOff.value = Math.max(-1500, Math.min(1500, v));
            app.beginUndoGroup("LDE \u2013 Y Offset");
            try { pushXYOffsetsToTargets(); } finally { app.endUndoGroup(); }
        };

        state.sldZDepth.onChanging = function() { state.fldZDepth.text = Math.round(state.sldZDepth.value).toString(); };
        state.sldZDepth.onChange = function() {
            state.fldZDepth.text = Math.round(state.sldZDepth.value).toString();
            app.beginUndoGroup("LDE \u2013 Z Depth");
            try { pushZDepthToTargets(); } finally { app.endUndoGroup(); }
        };
        state.fldZDepth.onChange = function() {
            var v = parseFloat(state.fldZDepth.text);
            if (isFinite(v)) state.sldZDepth.value = Math.max(-2000, Math.min(2000, v));
            app.beginUndoGroup("LDE \u2013 Z Depth");
            try { pushZDepthToTargets(); } finally { app.endUndoGroup(); }
        };

        function applyParametersToSingleRig(nullLyr, includeZDepth) {
            if (!isValidLayer(nullLyr)) return;
            try {
                var pMult = getEffectProp(nullLyr, "LDE_Intensity_Mult", "ADBE Slider Control-0001");
                var pSat = getEffectProp(nullLyr, "LDE_Saturation", "ADBE Slider Control-0001");
                var pAlpha = getEffectProp(nullLyr, "LDE_Alpha_Weight", "ADBE Slider Control-0001");
                var pW = getEffectProp(nullLyr, "LDE_Sample_Width", "ADBE Slider Control-0001");
                var pH = getEffectProp(nullLyr, "LDE_Sample_Height", "ADBE Slider Control-0001");
                var pSmooth = getEffectProp(nullLyr, "LDE_Smooth", "ADBE Slider Control-0001");
                var pOffset = getEffectProp(nullLyr, "LDE_Offset", "ADBE Slider Control-0001");
                var pBP = getEffectProp(nullLyr, "LDE_Black_Point", "ADBE Slider Control-0001");
                var pWP = getEffectProp(nullLyr, "LDE_White_Point", "ADBE Slider Control-0001");

                if (pMult) pMult.setValue(getMult());
                if (pSat) pSat.setValue(getSat());
                if (pAlpha) pAlpha.setValue(getAlpha());
                if (pW) pW.setValue(getZoneW());
                if (pH) pH.setValue(getZoneH());
                if (pSmooth) pSmooth.setValue(getSmooth());
                if (pOffset) pOffset.setValue(getOffset());
                if (pBP) pBP.setValue(getBP());
                if (pWP) pWP.setValue(getWP());

                var comp = nullLyr.containingComp;
                var lightLyr = getRigLightLayer(comp, nullLyr);
                if (isValidLayer(lightLyr)) {
                    if (includeZDepth) setLightZDepthOnly(lightLyr, getZDepth());
                    var lightOpts = lightLyr.property("ADBE Light Options Group");
                    if (lightOpts) {
                        var fallTypeProp = lightOpts.property("ADBE Light Falloff Type");
                        var fallStartProp = lightOpts.property("ADBE Light Falloff Start");
                        var fallDistProp = lightOpts.property("ADBE Light Falloff Distance");
                        var coneAngleProp = lightOpts.property("ADBE Light Cone Angle");
                        var coneFeatherProp = lightOpts.property("ADBE Light Cone Feather");

                        var selIdx = state.ddFalloff.selection ? state.ddFalloff.selection.index : 1;
                        var fTypeEnum = state.falloffIdxToEnum[selIdx] || 2;
                        if (fallTypeProp) fallTypeProp.setValue(fTypeEnum);
                        if (fallStartProp) fallStartProp.setValue(getFallRadius());
                        if (fallDistProp) fallDistProp.setValue(getFallDist());
                        if (lightLyr.lightType === LightType.SPOT) {
                            if (coneAngleProp) coneAngleProp.setValue(getConeAngle());
                            if (coneFeatherProp) coneFeatherProp.setValue(getConeFeather());
                        }
                    }
                }
            } catch(e) {}
        }

        function pushSettingsToLayer() {
            if (state._isSyncingUI) return;
            var targets = getTargetNullLayersForEdit();
            for (var i = 0; i < targets.length; i++) applyParametersToSingleRig(targets[i], false);
        }

        state.btnApplyAllRigs.onClick = function() {
            var comp = app.project ? app.project.activeItem : null;
            if (!comp || !(comp instanceof CompItem)) return;
            var pts = getSamplePoints(comp);
            if (pts.length === 0) return;
            app.beginUndoGroup(scriptName + " - Apply to All Rigs");
            try {
                for (var i = 0; i < pts.length; i++) applyParametersToSingleRig(pts[i], true);
                state.btnPreview.notify("onClick");
                logStatus(state.lblStatus, "Settings copied to " + pts.length + " light(s).", false);
            } catch (e) {
                logStatus(state.lblStatus, "Couldn't copy settings: " + e.message, true);
            } finally { app.endUndoGroup(); }
        };

        state.sldMult.onChanging = function() { state.fldMult.text = Math.round(state.sldMult.value).toString(); };
        state.sldMult.onChange = function() {
            state.fldMult.text = Math.round(state.sldMult.value).toString();
            app.beginUndoGroup("LDE \u2013 Intensity");
            try { pushSettingsToLayer(); } finally { app.endUndoGroup(); }
        };
        state.fldMult.onChange = function() {
            var v = parseFloat(state.fldMult.text);
            if (isFinite(v) && v >= 0 && v <= 500) state.sldMult.value = v;
            app.beginUndoGroup("LDE \u2013 Intensity");
            try { pushSettingsToLayer(); } finally { app.endUndoGroup(); }
        };

        state.sldSat.onChanging = function() { state.fldSat.text = Math.round(state.sldSat.value).toString(); };
        state.sldSat.onChange = function() {
            state.fldSat.text = Math.round(state.sldSat.value).toString();
            app.beginUndoGroup("LDE \u2013 Saturation");
            try { pushSettingsToLayer(); } finally { app.endUndoGroup(); }
        };
        state.fldSat.onChange = function() {
            var v = parseFloat(state.fldSat.text);
            if (isFinite(v) && v >= 0 && v <= 300) state.sldSat.value = v;
            app.beginUndoGroup("LDE \u2013 Saturation");
            try { pushSettingsToLayer(); } finally { app.endUndoGroup(); }
        };

        state.sldAlpha.onChanging = function() { state.fldAlpha.text = Math.round(state.sldAlpha.value).toString(); };
        state.sldAlpha.onChange = function() {
            state.fldAlpha.text = Math.round(state.sldAlpha.value).toString();
            app.beginUndoGroup("LDE \u2013 Alpha Ignore");
            try { pushSettingsToLayer(); } finally { app.endUndoGroup(); }
        };
        state.fldAlpha.onChange = function() {
            var v = parseFloat(state.fldAlpha.text);
            if (isFinite(v) && v >= 0 && v <= 100) state.sldAlpha.value = v;
            app.beginUndoGroup("LDE \u2013 Alpha Ignore");
            try { pushSettingsToLayer(); } finally { app.endUndoGroup(); }
        };

        state.fldZoneW.onChange = function() { app.beginUndoGroup("LDE - Zone W"); try { pushSettingsToLayer(); } finally { app.endUndoGroup(); } };
        state.fldZoneH.onChange = function() { app.beginUndoGroup("LDE - Zone H"); try { pushSettingsToLayer(); } finally { app.endUndoGroup(); } };
        state.fldSmooth.onChange = function() { app.beginUndoGroup("LDE - Smooth"); try { pushSettingsToLayer(); } finally { app.endUndoGroup(); } };
        state.fldOffset.onChange = function() { app.beginUndoGroup("LDE - Offset"); try { pushSettingsToLayer(); } finally { app.endUndoGroup(); } };
        state.fldBP.onChange = function() { app.beginUndoGroup("LDE - Black Point"); try { pushSettingsToLayer(); } finally { app.endUndoGroup(); } };
        state.fldWP.onChange = function() { app.beginUndoGroup("LDE - White Point"); try { pushSettingsToLayer(); } finally { app.endUndoGroup(); } };
        state.ddFalloff.onChange = function() { app.beginUndoGroup("LDE - Falloff"); try { pushSettingsToLayer(); } finally { app.endUndoGroup(); } };
        state.fldFallRadius.onChange = function() { app.beginUndoGroup("LDE - Falloff Radius"); try { pushSettingsToLayer(); } finally { app.endUndoGroup(); } };
        state.fldFallDist.onChange = function() { app.beginUndoGroup("LDE - Falloff Dist"); try { pushSettingsToLayer(); } finally { app.endUndoGroup(); } };
        state.fldConeAngle.onChange = function() { app.beginUndoGroup("LDE - Cone Angle"); try { pushSettingsToLayer(); } finally { app.endUndoGroup(); } };
        state.fldConeFeather.onChange = function() { app.beginUndoGroup("LDE - Cone Feather"); try { pushSettingsToLayer(); } finally { app.endUndoGroup(); } };

        // --- PRESETS ---
        state.btnSavePreset.onClick = function() {
            var file = File.saveDialog("Save Preset", "*.json");
            if (!file) return;
            var presetObj = {
                version: scriptVersion,
                baseName: state.fldName.text,
                grid: state.ddGrid.selection ? state.ddGrid.selection.index : 0,
                zoneW: parseFloat(state.fldW.text) || 50,
                zoneH: parseFloat(state.fldH.text) || 50,
                lightType: state.ddLightType.selection ? state.ddLightType.selection.index : 0,
                followXY: state.chkFollowXY.value,
                lookAt: state.chkLookAt.value,
                xOff: getXOff(), yOff: getYOff(), zDepth: getZDepth(),
                intensityMult: getMult(), saturation: getSat(), alphaWeight: getAlpha(),
                smooth: getSmooth(), offset: getOffset(),
                blackPoint: getBP(), whitePoint: getWP(),
                falloff: state.ddFalloff.selection ? state.ddFalloff.selection.index : 1,
                fallRadius: getFallRadius(), fallDist: getFallDist(),
                coneAngle: getConeAngle(), coneFeather: getConeFeather()
            };
            file.encoding = "UTF-8";
            if (file.open("w")) {
                file.write(JSON.stringify(presetObj, null, 2));
                file.close();
                logStatus(state.lblStatus, "Saved: " + file.displayName, false);
            }
        };

        state.btnLoadPreset.onClick = function() {
            var file = File.openDialog("Load Preset", "*.json");
            if (!file) return;
            file.encoding = "UTF-8";
            if (!file.open("r")) return;
            var raw = file.read();
            file.close();
            try {
                var preset = parseJSONSafe(raw);
                if (!preset) throw new Error("This isn't a Light Data Extractor preset.");
                suspendPresetHandlers();
                try {
                    if (preset.baseName !== undefined) state.fldName.text = preset.baseName;
                    if (preset.grid !== undefined) state.ddGrid.selection = preset.grid;
                    if (preset.zoneW !== undefined) { state.fldW.text = String(preset.zoneW); state.fldZoneW.text = String(preset.zoneW); }
                    if (preset.zoneH !== undefined) { state.fldH.text = String(preset.zoneH); state.fldZoneH.text = String(preset.zoneH); }
                    if (preset.lightType !== undefined) state.ddLightType.selection = preset.lightType;
                    if (preset.followXY !== undefined) { state.chkFollowXY.value = preset.followXY; state.chkStep4FollowXY.value = preset.followXY; }
                    if (preset.lookAt !== undefined) state.chkLookAt.value = preset.lookAt;
                    if (preset.xOff !== undefined) { state.fldXOff.text = String(preset.xOff); state.sldXOff.value = preset.xOff; }
                    if (preset.yOff !== undefined) { state.fldYOff.text = String(preset.yOff); state.sldYOff.value = preset.yOff; }
                    if (preset.zDepth !== undefined) { state.fldZDepth.text = String(preset.zDepth); state.sldZDepth.value = preset.zDepth; }
                    if (preset.intensityMult !== undefined) { state.fldMult.text = String(preset.intensityMult); state.sldMult.value = preset.intensityMult; }
                    if (preset.saturation !== undefined) { state.fldSat.text = String(preset.saturation); state.sldSat.value = preset.saturation; }
                    if (preset.alphaWeight !== undefined) { state.fldAlpha.text = String(preset.alphaWeight); state.sldAlpha.value = preset.alphaWeight; }
                    if (preset.smooth !== undefined) state.fldSmooth.text = String(preset.smooth);
                    if (preset.offset !== undefined) state.fldOffset.text = String(preset.offset);
                    if (preset.blackPoint !== undefined) state.fldBP.text = String(preset.blackPoint);
                    if (preset.whitePoint !== undefined) state.fldWP.text = String(preset.whitePoint);
                    if (preset.falloff !== undefined) state.ddFalloff.selection = preset.falloff;
                    if (preset.fallRadius !== undefined) state.fldFallRadius.text = String(preset.fallRadius);
                    if (preset.fallDist !== undefined) state.fldFallDist.text = String(preset.fallDist);
                    if (preset.coneAngle !== undefined) state.fldConeAngle.text = String(preset.coneAngle);
                    if (preset.coneFeather !== undefined) state.fldConeFeather.text = String(preset.coneFeather);
                } finally {
                    resumePresetHandlers();
                }
                app.beginUndoGroup("LDE - Apply Preset");
                try {
                    pushSettingsToLayer();
                    pushXYOffsetsToTargets();
                    pushZDepthToTargets();
                } finally { app.endUndoGroup(); }
                logStatus(state.lblStatus, "Loaded: " + file.displayName, false);
            } catch (e) {
                logStatus(state.lblStatus, "Couldn't load this preset: " + e.message, true);
            }
        };

        // --- CUSTOM LINKS ---
        var linkRows = [];

        function selectedLayer(dropdown) {
            if (!dropdown.selection) return null;
            var lyr = dropdown.selection.ldeLayer;
            return isValidLayer(lyr) ? lyr : null;
        }

        function populateRowDropdowns(rowObj, comp) {
            var prevSrc = selectedLayer(rowObj.ddSrc), prevTgt = selectedLayer(rowObj.ddTgt);
            rowObj.ddSrc.onChange = null; rowObj.ddTgt.onChange = null;
            rowObj.ddSrc.removeAll(); rowObj.ddTgt.removeAll();
            rowObj.comp = comp;
            rowObj.ddSrc.add("item", "(source...)"); rowObj.ddTgt.add("item", "(target...)");
            if (comp) {
                var pts = getSamplePoints(comp);
                for (var i = 0; i < pts.length; i++) rowObj.ddSrc.add("item", pts[i].name).ldeLayer = pts[i];
                for (var j = 1; j <= comp.numLayers; j++) {
                    var layer = comp.layer(j);
                    if (!isValidLayer(layer)) continue;
                    if (!isDataNullLayer(layer) && !layer.guideLayer) rowObj.ddTgt.add("item", layer.name).ldeLayer = layer;
                }
            }
            rowObj.ddSrc.selection = 0; rowObj.ddTgt.selection = 0;
            for (var s = 1; s < rowObj.ddSrc.items.length; s++) if (rowObj.ddSrc.items[s].ldeLayer === prevSrc) rowObj.ddSrc.selection = s;
            for (var t = 1; t < rowObj.ddTgt.items.length; t++) if (rowObj.ddTgt.items[t].ldeLayer === prevTgt) rowObj.ddTgt.selection = t;
            rowObj.ddSrc.onChange = function() { applyLinkRow(rowObj); };
            rowObj.ddTgt.onChange = function() { applyLinkRow(rowObj); };
        }

        function releaseRow(row) {
            LDE_LinkManager.restoreOwner(row);
            row.targetLayer = null; row.ddTgt.selection = 0;
        }

        function applyLinkRow(rowObj) {
            if (!app.project) return;
            var comp = app.project.activeItem;
            if (!comp || !(comp instanceof CompItem)) return;
            var source = selectedLayer(rowObj.ddSrc), target = selectedLayer(rowObj.ddTgt);
            var oldTarget = isValidLayer(rowObj.targetLayer) ? rowObj.targetLayer : null;
            app.beginUndoGroup(scriptName + " - Update Custom Link");
            try {
                if (!source || !target) { releaseRow(rowObj); return; }
                if (target.matchName !== "ADBE Light Layer" && !target.property("ADBE Effect Parade")) {
                    throw new Error("Target must be a Light or effect-capable layer.");
                }
                LDE_LinkManager.link(target, source, rowObj);
                try { if (oldTarget && oldTarget !== target) LDE_LinkManager.unlink(oldTarget, rowObj); }
                catch (e) { LDE_LinkManager.unlink(target, rowObj); throw e; }
                rowObj.targetLayer = target;
                logStatus(state.lblStatus, "Linked: " + source.name + " -> " + target.name, false);
            } catch (err) {
                logStatus(state.lblStatus, "Couldn't link these layers: " + err.message, true);
            } finally { app.endUndoGroup(); }
        }

        function addLinkRow() {
            var comp = app.project ? app.project.activeItem : null;
            var rowGroup = state.pLinkRows.add("group"); rowGroup.orientation = "row"; rowGroup.alignChildren = ["fill", "center"]; rowGroup.spacing = 3;
            var ddSrc = rowGroup.add("dropdownlist", undefined, []);
            rowGroup.add("statictext", undefined, "\u2192");
            var ddTgt = rowGroup.add("dropdownlist", undefined, []);
            var btnX = rowGroup.add("button", undefined, "\u2715"); btnX.maximumSize.width = 24;
            var rowObj = { rowGroup: rowGroup, ddSrc: ddSrc, ddTgt: ddTgt, targetLayer: null, comp: null };
            linkRows.push(rowObj);
            populateRowDropdowns(rowObj, (comp instanceof CompItem) ? comp : null);
            btnX.onClick = function() {
                app.beginUndoGroup(scriptName + " - Restore Target");
                try {
                    releaseRow(rowObj);
                    btnX.onClick = null;
                    ddSrc.onChange = null;
                    ddTgt.onChange = null;
                    state.pLinkRows.remove(rowGroup);
                    for (var i = 0; i < linkRows.length; i++) {
                        if (linkRows[i] === rowObj) { linkRows.splice(i, 1); break; }
                    }
                } finally {
                    app.endUndoGroup();
                    state.pLinkRows.layout.layout(true);
                    myPanel.layout.layout(true);
                }
            };
            state.pLinkRows.layout.layout(true); myPanel.layout.layout(true);
        }
        state.btnAddRow.onClick = addLinkRow;

        function syncUIFromLayer(selectInTimeline) {
            var lyr = getActiveNullLayer();
            if (!lyr) {
                state.pPosSettings.enabled = false;
                state.pSettings.enabled = false;
                state.btnApplyAllRigs.enabled = false;
                state.gSelectBar.enabled = false;
                return;
            }
            state.pPosSettings.enabled = true;
            state.pSettings.enabled = true;
            state.btnApplyAllRigs.enabled = true;
            state.gSelectBar.enabled = true;
            state.gXOff.enabled = !isAllLightsMode();
            state.gYOff.enabled = !isAllLightsMode();
            // Updating controls here can fire their onChange handlers; those must not write back to rigs.
            state._isSyncingUI = true;
            try {
                var pMult = getEffectProp(lyr, "LDE_Intensity_Mult", "ADBE Slider Control-0001");
                var pSat = getEffectProp(lyr, "LDE_Saturation", "ADBE Slider Control-0001");
                var pAlpha = getEffectProp(lyr, "LDE_Alpha_Weight", "ADBE Slider Control-0001");
                var pW = getEffectProp(lyr, "LDE_Sample_Width", "ADBE Slider Control-0001");
                var pH = getEffectProp(lyr, "LDE_Sample_Height", "ADBE Slider Control-0001");
                var pSmooth = getEffectProp(lyr, "LDE_Smooth", "ADBE Slider Control-0001");
                var pOffset = getEffectProp(lyr, "LDE_Offset", "ADBE Slider Control-0001");
                var pBP = getEffectProp(lyr, "LDE_Black_Point", "ADBE Slider Control-0001");
                var pWP = getEffectProp(lyr, "LDE_White_Point", "ADBE Slider Control-0001");

                if (pMult) { state.sldMult.value = pMult.value; state.fldMult.text = Math.round(pMult.value).toString(); }
                if (pSat) { state.sldSat.value = pSat.value; state.fldSat.text = Math.round(pSat.value).toString(); }
                if (pAlpha) { state.sldAlpha.value = pAlpha.value; state.fldAlpha.text = Math.round(pAlpha.value).toString(); }
                if (pW) state.fldZoneW.text = Math.round(pW.value).toString();
                if (pH) state.fldZoneH.text = Math.round(pH.value).toString();
                if (pSmooth) state.fldSmooth.text = Math.round(pSmooth.value).toString();
                if (pOffset) state.fldOffset.text = Math.round(pOffset.value).toString();
                if (pBP) state.fldBP.text = Math.round(pBP.value).toString();
                if (pWP) state.fldWP.text = Math.round(pWP.value).toString();

                var comp = lyr.containingComp;
                var lightLyr = getRigLightLayer(comp, lyr);
                var targetLyr = getRigTargetLayer(comp, lyr);

                state.btnSelLight.enabled = isValidLayer(lightLyr);
                state.btnSelTarget.enabled = isValidLayer(targetLyr);

                if (isValidLayer(lightLyr)) {
                    state.chkStep4FollowXY.value = isLightFollowingNull(lightLyr);
                    var coords = getLightOffsetsAndZ(lyr, lightLyr);
                    state.sldXOff.value = Math.max(-1500, Math.min(1500, coords.x));
                    state.fldXOff.text = Math.round(coords.x).toString();
                    state.sldYOff.value = Math.max(-1500, Math.min(1500, coords.y));
                    state.fldYOff.text = Math.round(coords.y).toString();
                    state.sldZDepth.value = Math.max(-2000, Math.min(2000, coords.z));
                    state.fldZDepth.text = Math.round(coords.z).toString();

                    var isSpot = (lightLyr.lightType === LightType.SPOT);
                    state.gSpotVals.enabled = isSpot;
                    var lightOpts = lightLyr.property("ADBE Light Options Group");
                    if (lightOpts) {
                        var fallTypeProp = lightOpts.property("ADBE Light Falloff Type");
                        var fallStartProp = lightOpts.property("ADBE Light Falloff Start");
                        var fallDistProp = lightOpts.property("ADBE Light Falloff Distance");
                        var coneAngleProp = lightOpts.property("ADBE Light Cone Angle");
                        var coneFeatherProp = lightOpts.property("ADBE Light Cone Feather");
                        if (fallTypeProp) {
                            var mappedIdx = state.falloffEnumToIdx[fallTypeProp.value];
                            state.ddFalloff.selection = (mappedIdx !== undefined) ? mappedIdx : 1;
                        }
                        if (fallStartProp) state.fldFallRadius.text = Math.round(fallStartProp.value).toString();
                        if (fallDistProp) state.fldFallDist.text = Math.round(fallDistProp.value).toString();
                        if (isSpot && coneAngleProp) state.fldConeAngle.text = Math.round(coneAngleProp.value).toString();
                        if (isSpot && coneFeatherProp) state.fldConeFeather.text = Math.round(coneFeatherProp.value).toString();
                    }
                } else {
                    state.gSpotVals.enabled = false;
                }

                if (selectInTimeline && comp) {
                    selectOnlyLayer(comp, lyr);
                    var fps = 1 / comp.frameDuration;
                    var frameIndex = Math.round(comp.time * fps);
                    var d = LDE_Core.extractDataAtFrame(lyr, lightLyr, targetLyr, frameIndex, fps);
                    updateSwatchDisplay({ rgb: d.rgb, intensity: d.intensity, luma: d.luma });
                }
            } catch(e) {
            } finally {
                state._isSyncingUI = false;
            }
        }

        function onListPointsChange() {
            if (state.lstPoints.selection) {
                state.ddActiveRig.onChange = null;
                state.ddActiveRig.selection = state.lstPoints.selection.index;
                state.ddActiveRig.onChange = onActiveRigDropdownChange;
            }
            syncUIFromLayer(true);
        }

        function onActiveRigDropdownChange() {
            if (state.ddActiveRig.selection) {
                state.lstPoints.onChange = null;
                state.lstPoints.selection = state.ddActiveRig.selection.index;
                state.lstPoints.onChange = onListPointsChange;
            }
            syncUIFromLayer(true);
        }

        function populateRigLists(comp) {
            var query = (state.fldSearch.text || "").toLowerCase().trim();
            var prevSelection = getActiveNullLayer();
            state.lstPoints.onChange = null;
            state.ddActiveRig.onChange = null;
            state.lstPoints.removeAll();
            state.ddActiveRig.removeAll();

            if (!comp) {
                state.lstPoints.add("item", "Open a composition");
                state.ddActiveRig.add("item", "Open a composition");
            } else {
                var pts = getSamplePoints(comp);
                var anyShown = false, targetIdx = 0, visibleIdx = 0;
                for (var i = 0; i < pts.length; i++) {
                    var name = getDisplayRigName(pts[i]);
                    if (query && name.toLowerCase().indexOf(query) === -1) continue;
                    var item1 = state.lstPoints.add("item", name);
                    item1.ldeLayer = pts[i];
                    var item2 = state.ddActiveRig.add("item", name);
                    item2.ldeLayer = pts[i];
                    if (pts[i] === prevSelection) targetIdx = visibleIdx;
                    visibleIdx++;
                    anyShown = true;
                }
                if (!anyShown) {
                    var msg = query ? "No matching lights" : "No lights yet";
                    state.lstPoints.add("item", msg);
                    state.ddActiveRig.add("item", msg);
                } else {
                    state.lstPoints.selection = targetIdx;
                    state.ddActiveRig.selection = targetIdx;
                }
            }
            state.lstPoints.onChange = onListPointsChange;
            state.ddActiveRig.onChange = onActiveRigDropdownChange;
        }

        state.lstPoints.onChange = onListPointsChange;
        state.ddActiveRig.onChange = onActiveRigDropdownChange;

        state.fldSearch.onChanging = function() {
            var comp = app.project ? app.project.activeItem : null;
            populateRigLists((comp instanceof CompItem) ? comp : null);
            syncUIFromLayer(false);
        };
        state.fldSearch.onChange = state.fldSearch.onChanging;
        state.btnClearSearch.onClick = function() {
            state.fldSearch.text = "";
            var comp = app.project ? app.project.activeItem : null;
            populateRigLists((comp instanceof CompItem) ? comp : null);
            syncUIFromLayer(false);
        };

        function refreshUI(comp) {
            LDE_LinkManager.prune();
            for (var r = 0; r < linkRows.length; r++) populateRowDropdowns(linkRows[r], comp);
            populateRigLists(comp);
            syncUIFromLayer(false);
        }

        // --- CREATE RIG(S) ---
        state.btnSetup.onClick = function() {
            if (!app.project) return;
            var comp = app.project.activeItem;
            if (!comp || !(comp instanceof CompItem)) {
                logStatus(state.lblStatus, "Open a composition, then try again.", true);
                return;
            }
            if (comp.selectedLayers.length === 0) {
                logStatus(state.lblStatus, "Select a footage layer in the timeline, then try again.", true);
                return;
            }
            var footageLayer = comp.selectedLayers[0];
            if (!(footageLayer instanceof AVLayer) || footageLayer.nullLayer || isDataNullLayer(footageLayer) || footageLayer.guideLayer) {
                logStatus(state.lblStatus, "Select a video, image, or pre-comp layer, then try again.", true);
                return;
            }
            var baseName = state.fldName.text || "LDE Point";
            var reqW = parseFloat(state.fldW.text) || 50;
            var reqH = parseFloat(state.fldH.text) || 50;
            var isSpot = (state.ddLightType.selection && state.ddLightType.selection.index === 1);
            var useLookAt = state.chkLookAt.value;

            var gIdx = state.ddGrid.selection ? state.ddGrid.selection.index : 0;
            var cols = state.gridSpecs[gIdx].cols;
            var rows = state.gridSpecs[gIdx].rows;
            var initialZ = getZDepth();
            var lastCreatedNull = null;

            app.beginUndoGroup(scriptName + " - Create Light Rig(s)");
            try {
                for (var r = 0; r < rows; r++) {
                    for (var c = 0; c < cols; c++) {
                        var rigId = nextRigId();
                        var cellX = Math.round(comp.width * ((c + 0.5) / cols));
                        var cellY = Math.round(comp.height * ((r + 0.5) / rows));

                        var finalName = uniqueName(comp, baseName);
                        var lightName = finalName;
                        var zoneName = finalName + " Zone";
                        var nullName = finalName + " Data";
                        var targetName = finalName + " Target";

                        var nullCtrl = comp.layers.addNull();
                        applyLayerAndSourceName(nullCtrl, nullName);
                        nullCtrl.comment = "LDE_DATA|" + rigId;
                        nullCtrl.label = 10;
                        var nullCenter = [nullCtrl.width / 2, nullCtrl.height / 2, 0];
                        nullCtrl.property("ADBE Transform Group").property("ADBE Anchor Point").setValue(nullCenter);
                        nullCtrl.property("ADBE Transform Group").property("ADBE Position").setValue([cellX, cellY, 0]);

                        var targetCtrl = null;
                        if (useLookAt) {
                            targetCtrl = comp.layers.addNull();
                            applyLayerAndSourceName(targetCtrl, targetName);
                            targetCtrl.comment = "LDE_TARGET|" + rigId;
                            targetCtrl.label = 9;
                            targetCtrl.threeDLayer = true;
                            targetCtrl.property("ADBE Transform Group").property("ADBE Anchor Point").setValue(nullCenter);
                            targetCtrl.property("ADBE Transform Group").property("ADBE Position").setValue([cellX, cellY, 0]);
                        }

                        var shapeLyr = comp.layers.addShape();
                        shapeLyr.name = zoneName;
                        shapeLyr.comment = "LDE_ZONE|" + rigId;
                        shapeLyr.label = 10;
                        shapeLyr.guideLayer = true;
                        shapeLyr.parent = nullCtrl;
                        shapeLyr.property("ADBE Transform Group").property("ADBE Position").setValue([nullCtrl.width / 2, nullCtrl.height / 2]);

                        var lightLyr = comp.layers.addLight(lightName, [comp.width / 2, comp.height / 2]);
                        lightLyr.lightType = isSpot ? LightType.SPOT : LightType.POINT;
                        lightLyr.comment = "LDE_LIGHT|" + rigId;
                        lightLyr.label = 10;

                        if (state.chkFollowXY.value) {
                            lightLyr.property("ADBE Transform Group").property("ADBE Position").setValue([comp.width / 2, comp.height / 2, initialZ]);
                            lightLyr.property("ADBE Transform Group").property("ADBE Position").expression = LDE_Core.Expressions.buildLightPositionFollow(nullName);
                        } else {
                            lightLyr.property("ADBE Transform Group").property("ADBE Position").setValue([cellX, cellY, initialZ]);
                        }

                        var lightOpts = lightLyr.property("ADBE Light Options Group");
                        if (lightOpts) {
                            var selIdx = state.ddFalloff.selection ? state.ddFalloff.selection.index : 1;
                            var fTypeEnum = state.falloffIdxToEnum[selIdx] || 2;
                            if (lightOpts.property("ADBE Light Falloff Type")) lightOpts.property("ADBE Light Falloff Type").setValue(fTypeEnum);
                            if (lightOpts.property("ADBE Light Falloff Start")) lightOpts.property("ADBE Light Falloff Start").setValue(getFallRadius());
                            if (lightOpts.property("ADBE Light Falloff Distance")) lightOpts.property("ADBE Light Falloff Distance").setValue(getFallDist());
                            if (isSpot && lightOpts.property("ADBE Light Cone Angle")) lightOpts.property("ADBE Light Cone Angle").setValue(getConeAngle());
                            if (isSpot && lightOpts.property("ADBE Light Cone Feather")) lightOpts.property("ADBE Light Cone Feather").setValue(getConeFeather());
                        }

                        if (useLookAt && targetCtrl && isSpot) {
                            var poiProp = lightLyr.property("ADBE Transform Group").property("ADBE Anchor Point");
                            if (poiProp && poiProp.canSetExpression) poiProp.expression = LDE_Core.Expressions.buildPointOfInterestFollow(targetName);
                        }

                        var currentFootageIdx = footageLayer.index;
                        addControlEffect(nullCtrl, "ADBE Slider Control", "LDE_Sample_Width", "ADBE Slider Control-0001", reqW);
                        addControlEffect(nullCtrl, "ADBE Slider Control", "LDE_Sample_Height", "ADBE Slider Control-0001", reqH);
                        addControlEffect(nullCtrl, "ADBE Layer Control", "LDE_Source_Layer", "ADBE Layer Control-0001", currentFootageIdx);

                        addControlEffect(nullCtrl, "ADBE Slider Control", "LDE_Intensity_Mult", "ADBE Slider Control-0001", getMult());
                        addControlEffect(nullCtrl, "ADBE Slider Control", "LDE_Saturation", "ADBE Slider Control-0001", getSat());
                        addControlEffect(nullCtrl, "ADBE Slider Control", "LDE_Alpha_Weight", "ADBE Slider Control-0001", getAlpha());
                        addControlEffect(nullCtrl, "ADBE Slider Control", "LDE_Smooth", "ADBE Slider Control-0001", getSmooth());
                        addControlEffect(nullCtrl, "ADBE Slider Control", "LDE_Offset", "ADBE Slider Control-0001", getOffset());
                        addControlEffect(nullCtrl, "ADBE Slider Control", "LDE_Black_Point", "ADBE Slider Control-0001", getBP());
                        addControlEffect(nullCtrl, "ADBE Slider Control", "LDE_White_Point", "ADBE Slider Control-0001", getWP());

                        var colorFx = addControlEffect(nullCtrl, "ADBE Color Control", "LDE_Raw_RGB", "ADBE Color Control-0001", [0, 0, 0, 1]);
                        colorFx.property("ADBE Color Control-0001").expression = LDE_Core.Expressions.buildRawRGB();

                        var intFx = addControlEffect(nullCtrl, "ADBE Slider Control", "LDE_Intensity_Output", "ADBE Slider Control-0001", 0);
                        intFx.property("ADBE Slider Control-0001").expression = LDE_Core.Expressions.buildIntensity();

                        buildGuideZoneGeometry(shapeLyr);
                        LDE_LinkManager.link(lightLyr, nullCtrl, "System_AutoRig", rigId);
                        lastCreatedNull = nullCtrl;
                    }
                }
                state.fldSearch.text = "";
                if (lastCreatedNull) selectOnlyLayer(comp, lastCreatedNull);
                refreshUI(comp);
                state.btnPreview.notify("onClick");
                logStatus(state.lblStatus, "Created " + (cols * rows) + " light(s).", false);
            } catch (e) {
                logStatus(state.lblStatus, "Couldn't create lights: " + e.message, true);
            } finally { app.endUndoGroup(); }
        };

        state.btnRefresh.onClick = function() {
            var comp = app.project ? app.project.activeItem : null;
            refreshUI((comp instanceof CompItem) ? comp : null);
            logStatus(state.lblStatus, "List updated.", false);
        };

        state.btnPreview.onClick = function() {
            var comp = app.project ? app.project.activeItem : null;
            if (!comp || !(comp instanceof CompItem)) return;
            var pts = getSamplePoints(comp);
            if (!pts.length) return;
            var fps = 1 / comp.frameDuration;
            var frameIndex = Math.round(comp.time * fps);
            state.previewList.removeAll();
            for (var i = 0; i < pts.length; i++) {
                var lightLyr = getRigLightLayer(comp, pts[i]);
                var targetLyr = getRigTargetLayer(comp, pts[i]);
                var data = LDE_Core.extractDataAtFrame(pts[i], lightLyr, targetLyr, frameIndex, fps);
                var liteData = { rgb: data.rgb, intensity: data.intensity, luma: data.luma };
                var item = state.previewList.add("item", getDisplayRigName(pts[i]) + " | " + rgbToHex(data.rgb[0], data.rgb[1], data.rgb[2]) + " | Brightness: " + data.intensity.toFixed(1));
                item.ldeLiteData = liteData;
                if (i === 0) { state.previewList.selection = item; updateSwatchDisplay(liteData); }
            }
        };

        // --- BAKE / RESTORE / EXPORT ---
        function hasTargetLayer(pairs, lyr) {
            for (var i = 0; i < pairs.length; i++) if (pairs[i].targetLayer === lyr) return true;
            return false;
        }

        function isRigIdAvailable(comp, rigId) {
            if (!rigId || !/^[^\s;|]+$/.test(rigId)) return false;
            for (var i = 1; i <= comp.numLayers; i++) {
                if (extractRigId(comp.layer(i)) === rigId) return false;
            }
            return true;
        }

        function findDataNullByRigId(comp, rigId) {
            if (!comp || !rigId) return null;
            for (var i = 1; i <= comp.numLayers; i++) {
                var lyr = comp.layer(i);
                if (isValidLayer(lyr) && lyr.comment === "LDE_DATA|" + rigId) return lyr;
            }
            return null;
        }

        function collectCompPairs(comp) {
            var pairs = [];
            for (var i = 1; i <= comp.numLayers; i++) {
                var lyr = comp.layer(i);
                if (!isValidLayer(lyr) || hasTargetLayer(pairs, lyr)) continue;
                var srcNull = null, ownerTag = null;
                var rec = LDE_LinkManager.find(lyr);

                if (rec && isValidLayer(rec.source) && rec.source.containingComp === comp) {
                    srcNull = rec.source;
                    ownerTag = rec.owner;
                } else if (lyr.matchName === "ADBE Light Layer" && lyr.comment) {
                    var rigId = extractRigId(lyr);
                    if (rigId) {
                        srcNull = findDataNullByRigId(comp, rigId);
                        ownerTag = "System_AutoRig";
                    } else if (lyr.comment.indexOf("LDE_SOURCE:") === 0) {
                        var srcName = lyr.comment.substring("LDE_SOURCE:".length);
                        srcNull = comp.layer(srcName);
                        ownerTag = "System_AutoRig";
                    }
                } else {
                    var routeProp = getEffectProp(lyr, "LDE_Source_Null", "ADBE Layer Control-0001");
                    if (routeProp && routeProp.value > 0 && routeProp.value <= comp.numLayers) {
                        var candidate = comp.layer(routeProp.value);
                        if (isDataNullLayer(candidate)) {
                            srcNull = candidate;
                            ownerTag = "System_Custom";
                        }
                    }
                }
                if (isValidLayer(srcNull) && !hasTargetLayer(pairs, lyr)) {
                    var posProp = lyr.property("ADBE Transform Group").property("ADBE Position");
                    var poiProp = lyr.property("ADBE Transform Group").property("ADBE Anchor Point");
                    var hasPosFollow = Boolean(posProp && posProp.expression && posProp.expression.indexOf("LDE_Light_XY_Follow") !== -1);
                    var hasPOIFollow = Boolean(poiProp && poiProp.expression && poiProp.expression.indexOf("LDE_Look_At_Target_POI") !== -1);
                    pairs.push({
                        sourceNull: srcNull,
                        targetLayer: lyr,
                        targetNull: getRigTargetLayer(comp, srcNull),
                        owner: ownerTag,
                        bakePos: hasPosFollow,
                        bakePOI: hasPOIFollow
                    });
                }
            }
            return pairs;
        }

        state.btnBake.onClick = function() {
            var comp = app.project ? app.project.activeItem : null;
            if (!comp || !(comp instanceof CompItem)) return;
            var pairs = collectCompPairs(comp);
            if (!pairs.length) {
                logStatus(state.lblStatus, "There are no linked lights to bake.", true);
                return;
            }
            var bounds = LDE_Core.Time.getBounds(comp, state.ddRange.selection && state.ddRange.selection.index === 1);
            var doSimplify = state.chkSimplify.value;
            var tolerance = getTolerance();
            var total = bounds.endFrame - bounds.startFrame + 1;
            var noTimeout = state.chkNoTimeout.value;
            var rdpBudgetPerProp = noTimeout ? 600000 : Math.max(2500, total * 5);

            state.progressBar.value = 0;
            logStatus(state.lblStatus, "Baking " + pairs.length + " light(s)...", false);

            app.beginUndoGroup(scriptName + " - Bake Links");
            try {
                var batchTimes = [];
                var batchData = [];
                for (var p = 0; p < pairs.length; p++) batchData.push({ intensities: [], colors: [], positions: [], pois: [] });

                for (var f = bounds.startFrame; f <= bounds.endFrame; f++) {
                    batchTimes.push(LDE_Core.Time.frameToTime(f, bounds.fps));
                    for (var pIdx = 0; pIdx < pairs.length; pIdx++) {
                        var pr = pairs[pIdx];
                        var d = LDE_Core.extractDataAtFrame(pr.sourceNull, pr.targetLayer, pr.targetNull, f, bounds.fps);
                        var colProp = LDE_LinkManager.getTargetProp(pr.targetLayer, "color");
                        batchData[pIdx].intensities.push(d.intensity);
                        batchData[pIdx].colors.push(formatColorForProp(colProp, d.rgb));
                        batchData[pIdx].positions.push(d.position);
                        if (d.targetPosition) batchData[pIdx].pois.push(d.targetPosition);
                    }
                    state.progressBar.value = Math.min(75, Math.round(((f - bounds.startFrame + 1) / total) * 75));
                }

                LDE_LinkManager.prepareBake(pairs);

                var kfStats = { before: 0, after: 0 };
                function simplifyAndTrack(prop, tol, budget) {
                    if (!prop) return;
                    var before = prop.numKeys;
                    if (before < 3) return;
                    simplifyPropertyKeys(prop, tol, budget);
                    kfStats.before += before;
                    kfStats.after += prop.numKeys;
                }

                for (var j = 0; j < pairs.length; j++) {
                    var pair = pairs[j];
                    var b = batchData[j];
                    var iProp = LDE_LinkManager.getTargetProp(pair.targetLayer, "intensity");
                    var cProp = LDE_LinkManager.getTargetProp(pair.targetLayer, "color");
                    if (iProp && batchTimes.length) iProp.setValuesAtTimes(batchTimes, b.intensities);
                    if (cProp && batchTimes.length) cProp.setValuesAtTimes(batchTimes, b.colors);

                    if (pair.bakePos && batchTimes.length) {
                        pair.targetLayer.property("ADBE Transform Group").property("ADBE Position").setValuesAtTimes(batchTimes, b.positions);
                    }
                    if (pair.bakePOI && b.pois.length === batchTimes.length) {
                        pair.targetLayer.property("ADBE Transform Group").property("ADBE Anchor Point").setValuesAtTimes(batchTimes, b.pois);
                    }

                    if (doSimplify) {
                        if (iProp) simplifyAndTrack(iProp, tolerance, rdpBudgetPerProp);
                        if (cProp) simplifyAndTrack(cProp, tolerance, rdpBudgetPerProp);
                        if (pair.bakePos) simplifyAndTrack(pair.targetLayer.property("ADBE Transform Group").property("ADBE Position"), Math.max(0.5, tolerance * 50), rdpBudgetPerProp);
                        if (pair.bakePOI) simplifyAndTrack(pair.targetLayer.property("ADBE Transform Group").property("ADBE Anchor Point"), Math.max(0.5, tolerance * 50), rdpBudgetPerProp);
                    }
                    state.progressBar.value = Math.min(100, 75 + Math.round(((j + 1) / pairs.length) * 25));
                }

                LDE_LinkManager.completeBake(pairs);
                state.progressBar.value = 100;

                var summary = "Baked " + pairs.length + " light" + (pairs.length === 1 ? "" : "s");
                if (doSimplify && kfStats.before > 0) {
                    var removed = kfStats.before - kfStats.after;
                    var pct = Math.round((removed / kfStats.before) * 100);
                    summary += " (" + kfStats.before + " \u2192 " + kfStats.after + " keys, -" + pct + "%)";
                }
                logStatus(state.lblStatus, summary, false);
            } catch (error) {
                try { LDE_LinkManager.restorePairs(pairs); } catch (restoreErr) {}
                state.progressBar.value = 0;
                logStatus(state.lblStatus, "Couldn't bake: " + error.message, true);
            } finally { app.endUndoGroup(); }
        };

        state.btnRestore.onClick = function() {
            var comp = app.project ? app.project.activeItem : null;
            if (!comp || !(comp instanceof CompItem)) return;
            var pairs = collectCompPairs(comp);
            if (!pairs.length) {
                logStatus(state.lblStatus, "There are no lights to restore.", true);
                return;
            }
            app.beginUndoGroup(scriptName + " - Restore Live Links");
            try {
                var restoredCount = 0;
                var restoreErrors = [];
                for (var i = 0; i < pairs.length; i++) {
                    var p = pairs[i];
                    var isSystem = (p.owner === "System_AutoRig" || p.owner === "System_ImportRig");
                    try {
                        var rec = LDE_LinkManager.find(p.targetLayer);
                        var hadPosState = Boolean(rec && rec.posState);
                        var hadPOIState = Boolean(rec && rec.poiState);
                        // Only a position this script baked may be rebuilt; user keyframes must survive.
                        var hadBakedPos = (p.targetLayer.comment.indexOf(BAKED_POS_TAG) !== -1);

                        LDE_LinkManager.unlink(p.targetLayer, p.owner);

                        if (isSystem) {
                            LDE_LinkManager.link(p.targetLayer, p.sourceNull, p.owner, extractRigId(p.sourceNull));

                            var posProp = p.targetLayer.property("ADBE Transform Group").property("ADBE Position");
                            if (!hadPosState && hadBakedPos && posProp) {
                                var curLightW = posProp.valueAtTime(comp.time, false);
                                var curNullW = p.sourceNull.property("ADBE Transform Group").property("ADBE Position").valueAtTime(comp.time, false);
                                var preservedOffset = [
                                    (comp.width / 2) + (curLightW[0] - curNullW[0]),
                                    (comp.height / 2) + (curLightW[1] - curNullW[1]),
                                    curLightW.length > 2 ? curLightW[2] : getZDepth()
                                ];
                                while (posProp.numKeys) posProp.removeKey(posProp.numKeys);
                                posProp.setValue(preservedOffset);
                                posProp.expression = LDE_Core.Expressions.buildLightPositionFollow(p.sourceNull.name);
                            }

                            if (!hadPOIState && isValidLayer(p.targetNull) && p.targetLayer.lightType === LightType.SPOT) {
                                var poiProp = p.targetLayer.property("ADBE Transform Group").property("ADBE Anchor Point");
                                if (poiProp) {
                                    while (poiProp.numKeys) poiProp.removeKey(poiProp.numKeys);
                                    poiProp.expression = LDE_Core.Expressions.buildPointOfInterestFollow(p.targetNull.name);
                                }
                            }
                        } else if (p.owner && typeof p.owner === "object") {
                            try { LDE_LinkManager.link(p.targetLayer, p.sourceNull, p.owner, null); }
                            catch (linkErr) { restoreErrors.push("row relink: " + (linkErr.message || linkErr.toString())); }
                        }
                        restoredCount++;
                    } catch (e) { restoreErrors.push(e.message || e.toString()); }
                }
                state.progressBar.value = 0;
                syncUIFromLayer(false);
                if (restoreErrors.length > 0) {
                    logStatus(state.lblStatus, "Restored " + restoredCount + ". Error: " + restoreErrors[0], true);
                } else {
                    logStatus(state.lblStatus, "Restored " + restoredCount + " light(s).", false);
                }
            } catch (e) {
                logStatus(state.lblStatus, "Couldn't restore: " + e.message, true);
            } finally { app.endUndoGroup(); }
        };

        state.btnExport.onClick = function() {
            try {
                var comp = app.project ? app.project.activeItem : null;
                if (!comp || !(comp instanceof CompItem)) return;
                var pts = getSamplePoints(comp);
                if (pts.length === 0) {
                    logStatus(state.lblStatus, "There are no lights to export. Create some in step 1.", true);
                    return;
                }
                var file = File.saveDialog("Export Light Data", "JSON Files:*.json");
                if (!file) { logStatus(state.lblStatus, "Export cancelled.", false); return; }

                var bounds = LDE_Core.Time.getBounds(comp, state.ddRange.selection && state.ddRange.selection.index === 1);
                var total = bounds.endFrame - bounds.startFrame + 1;
                state.progressBar.value = 0;

                var outData = {
                    schemaVersion: "1.0",
                    comp: comp.name, compWidth: comp.width, compHeight: comp.height,
                    fps: Number(bounds.fps.toFixed(4)),
                    startFrame: bounds.startFrame, endFrame: bounds.endFrame,
                    sources: []
                };

                for (var i = 0; i < pts.length; i++) {
                    var pt = pts[i];
                    var lightLyr = getRigLightLayer(comp, pt);
                    var targetLyr = getRigTargetLayer(comp, pt);

                    var pMult = getEffectProp(pt, "LDE_Intensity_Mult", "ADBE Slider Control-0001");
                    var pSat = getEffectProp(pt, "LDE_Saturation", "ADBE Slider Control-0001");
                    var pAlpha = getEffectProp(pt, "LDE_Alpha_Weight", "ADBE Slider Control-0001");
                    var pW = getEffectProp(pt, "LDE_Sample_Width", "ADBE Slider Control-0001");
                    var pH = getEffectProp(pt, "LDE_Sample_Height", "ADBE Slider Control-0001");
                    var pSmooth = getEffectProp(pt, "LDE_Smooth", "ADBE Slider Control-0001");
                    var pOffset = getEffectProp(pt, "LDE_Offset", "ADBE Slider Control-0001");
                    var pBP = getEffectProp(pt, "LDE_Black_Point", "ADBE Slider Control-0001");
                    var pWP = getEffectProp(pt, "LDE_White_Point", "ADBE Slider Control-0001");

                    var fallType = 2, fallRadius = 500, fallDist = 500, coneAngle = 45, coneFeather = 50;
                    if (isValidLayer(lightLyr)) {
                        var lOpts = lightLyr.property("ADBE Light Options Group");
                        if (lOpts) {
                            if (lOpts.property("ADBE Light Falloff Type")) fallType = lOpts.property("ADBE Light Falloff Type").value;
                            if (lOpts.property("ADBE Light Falloff Start")) fallRadius = lOpts.property("ADBE Light Falloff Start").value;
                            if (lOpts.property("ADBE Light Falloff Distance")) fallDist = lOpts.property("ADBE Light Falloff Distance").value;
                            if (lOpts.property("ADBE Light Cone Angle")) coneAngle = lOpts.property("ADBE Light Cone Angle").value;
                            if (lOpts.property("ADBE Light Cone Feather")) coneFeather = lOpts.property("ADBE Light Cone Feather").value;
                        }
                    }

                    var sourceObj = {
                        name: getDisplayRigName(pt),
                        rigId: extractRigId(pt) || ("rig_" + i),
                        lightType: (isValidLayer(lightLyr) && lightLyr.lightType === LightType.SPOT) ? "SPOT" : "POINT",
                        hasTarget: isValidLayer(targetLyr),
                        settings: {
                            intensityMultiplier: pMult ? pMult.value : 150,
                            saturation: pSat ? pSat.value : 100,
                            alphaWeight: pAlpha ? pAlpha.value : 0,
                            zoneW: pW ? pW.value : 50,
                            zoneH: pH ? pH.value : 50,
                            smoothFrames: pSmooth ? pSmooth.value : 0,
                            offsetFrames: pOffset ? pOffset.value : 0,
                            blackPoint: pBP ? pBP.value : 0,
                            whitePoint: pWP ? pWP.value : 100,
                            falloffType: fallType, falloffRadius: fallRadius, falloffDistance: fallDist,
                            coneAngle: coneAngle, coneFeather: coneFeather
                        },
                        frames: []
                    };

                    for (var frame = bounds.startFrame; frame <= bounds.endFrame; frame++) {
                        var data = LDE_Core.extractDataAtFrame(pt, lightLyr, targetLyr, frame, bounds.fps);
                        var frameEntry = {
                            time: Number(data.time.toFixed(5)),
                            frame: data.frame,
                            intensity: Number(data.intensity.toFixed(4)),
                            luma: Number(data.luma.toFixed(4)),
                            rgb: [Number(data.rgb[0].toFixed(4)), Number(data.rgb[1].toFixed(4)), Number(data.rgb[2].toFixed(4))],
                            position: [Number(data.position[0].toFixed(2)), Number(data.position[1].toFixed(2)), Number(data.position[2].toFixed(2))]
                        };
                        if (data.targetPosition) {
                            frameEntry.targetPosition = [
                                Number(data.targetPosition[0].toFixed(2)),
                                Number(data.targetPosition[1].toFixed(2)),
                                Number(data.targetPosition[2].toFixed(2))
                            ];
                        }
                        sourceObj.frames.push(frameEntry);
                        if (frame % Math.max(1, Math.floor(total / 20)) === 0) {
                            state.progressBar.value = Math.min(95, Math.round(((frame - bounds.startFrame) / total) * 95));
                        }
                    }
                    outData.sources.push(sourceObj);
                    state.progressBar.value = Math.min(100, Math.round(((i + 1) / pts.length) * 100));
                }

                var footageWarnings = [];
                if (state.chkIncludeFootage.value) {
                    var footage = collectFootageData(comp, pts, bounds);
                    if (footage.data) outData.footage = footage.data;
                    footageWarnings = footage.warnings;
                }

                file.encoding = "UTF-8";
                if (!file.open("w")) throw new Error("The file can't be written. Choose another location.");
                file.write(JSON.stringify(outData, null, 2));
                file.close();
                state.progressBar.value = 100;
                var exportMsg = "Exported " + pts.length + " light(s)" + (outData.footage ? " and footage." : ".");
                if (footageWarnings.length) {
                    logStatus(state.lblStatus, exportMsg + " " + footageWarnings.join(" "), false);
                    alert(exportMsg + "\n\n" + footageWarnings.join("\n"), scriptName);
                } else {
                    logStatus(state.lblStatus, exportMsg, false);
                }
            } catch (e) {
                logStatus(state.lblStatus, "Couldn't export: " + e.message, true);
            }
        };

        // --- IMPORT ---
        state.btnImportJSON.onClick = function() {
            try {
                var comp = app.project ? app.project.activeItem : null;
                if (!comp || !(comp instanceof CompItem)) {
                    logStatus(state.lblStatus, "Open a composition, then try again.", true);
                    return;
                }
                var file = File.openDialog("Import Light Data", "JSON Files:*.json");
                if (!file) { logStatus(state.lblStatus, "Import cancelled.", false); return; }

                file.encoding = "UTF-8";
                if (!file.open("r")) throw new Error("Could not open JSON file: " + file.fsName);
                var rawText = file.read();
                file.close();

                var importData = parseJSONSafe(rawText);
                if (!importData || !importData.sources) throw new Error("This isn't a Light Data Extractor file.");

                var sources = toPlainArray(importData.sources);
                if (sources.length === 0) { logStatus(state.lblStatus, "This file has no lights in it.", true); return; }

                var jsonFps = safeNum(importData.fps, 1 / comp.frameDuration);
                var compFps = 1 / comp.frameDuration;
                var scaleX = importData.compWidth ? (comp.width / safeNum(importData.compWidth, comp.width)) : 1;
                var scaleY = importData.compHeight ? (comp.height / safeNum(importData.compHeight, comp.height)) : 1;

                var isLinkedMode = (state.ddImportMode.selection && state.ddImportMode.selection.index === 1);
                state.progressBar.value = 0;
                var successCount = 0;
                var rigErrors = [];

                app.beginUndoGroup(scriptName + " - Import JSON");
                try {
                    for (var s = 0; s < sources.length; s++) {
                        var createdForThisRig = [];
                        try {
                            var src = sources[s];
                            var rigName = src.name || ("Imported Rig " + (s + 1));
                            var rigId = String(src.rigId || "");
                            if (!isRigIdAvailable(comp, rigId)) rigId = nextRigId();

                            var rawType = String(src.lightType || "POINT").toUpperCase();
                            var resolvedLightType = LightType.POINT, isSpot = false;
                            if (rawType.indexOf("SPOT") !== -1) { resolvedLightType = LightType.SPOT; isSpot = true; }
                            else if (rawType.indexOf("PARALLEL") !== -1) { resolvedLightType = LightType.PARALLEL; }
                            else if (rawType.indexOf("AMBIENT") !== -1) { resolvedLightType = LightType.AMBIENT; }

                            var hasTarget = Boolean(src.hasTarget);
                            var settings = src.settings || {};
                            var frames = toPlainArray(src.frames);

                            var finalName = uniqueName(comp, rigName);
                            var nullName = finalName + " Data";
                            var targetName = finalName + " Target";
                            var zoneName = finalName + " Zone";

                            var nullCtrl = comp.layers.addNull();
                            createdForThisRig.push(nullCtrl);
                            applyLayerAndSourceName(nullCtrl, nullName);
                            nullCtrl.label = 10;
                            nullCtrl.comment = "LDE_DATA|" + rigId;
                            var nullCenter = [nullCtrl.width / 2, nullCtrl.height / 2, 0];
                            nullCtrl.property("ADBE Transform Group").property("ADBE Anchor Point").setValue(nullCenter);

                            addControlEffect(nullCtrl, "ADBE Slider Control", "LDE_Sample_Width", "ADBE Slider Control-0001", safeNum(settings.zoneW, 50));
                            addControlEffect(nullCtrl, "ADBE Slider Control", "LDE_Sample_Height", "ADBE Slider Control-0001", safeNum(settings.zoneH, 50));
                            addControlEffect(nullCtrl, "ADBE Layer Control", "LDE_Source_Layer", "ADBE Layer Control-0001", 0);
                            addControlEffect(nullCtrl, "ADBE Slider Control", "LDE_Intensity_Mult", "ADBE Slider Control-0001", safeNum(settings.intensityMultiplier, 150));
                            addControlEffect(nullCtrl, "ADBE Slider Control", "LDE_Saturation", "ADBE Slider Control-0001", safeNum(settings.saturation, 100));
                            addControlEffect(nullCtrl, "ADBE Slider Control", "LDE_Alpha_Weight", "ADBE Slider Control-0001", safeNum(settings.alphaWeight, 0));
                            addControlEffect(nullCtrl, "ADBE Slider Control", "LDE_Smooth", "ADBE Slider Control-0001", safeNum(settings.smoothFrames, 0));
                            addControlEffect(nullCtrl, "ADBE Slider Control", "LDE_Offset", "ADBE Slider Control-0001", safeNum(settings.offsetFrames, 0));
                            addControlEffect(nullCtrl, "ADBE Slider Control", "LDE_Black_Point", "ADBE Slider Control-0001", safeNum(settings.blackPoint, 0));
                            addControlEffect(nullCtrl, "ADBE Slider Control", "LDE_White_Point", "ADBE Slider Control-0001", safeNum(settings.whitePoint, 100));

                            var colorFx = addControlEffect(nullCtrl, "ADBE Color Control", "LDE_Raw_RGB", "ADBE Color Control-0001", [0, 0, 0, 1]);
                            var intFx = addControlEffect(nullCtrl, "ADBE Slider Control", "LDE_Intensity_Output", "ADBE Slider Control-0001", 0);

                            // Adding an effect invalidates earlier references, so fetch both after the last add.
                            var dataColorProp = getEffectProp(nullCtrl, "LDE_Raw_RGB", "ADBE Color Control-0001");
                            var dataIntProp = getEffectProp(nullCtrl, "LDE_Intensity_Output", "ADBE Slider Control-0001");

                            if (isLinkedMode) {
                                dataColorProp.expression = LDE_Core.Expressions.buildRawRGB();
                                dataIntProp.expression = LDE_Core.Expressions.buildIntensity();
                            }

                            var targetCtrl = null;
                            if (hasTarget || isSpot) {
                                targetCtrl = comp.layers.addNull();
                                createdForThisRig.push(targetCtrl);
                                applyLayerAndSourceName(targetCtrl, targetName);
                                targetCtrl.comment = "LDE_TARGET|" + rigId;
                                targetCtrl.label = 9;
                                targetCtrl.threeDLayer = true;
                                targetCtrl.property("ADBE Transform Group").property("ADBE Anchor Point").setValue(nullCenter);
                            }

                            var shapeLyr = comp.layers.addShape();
                            createdForThisRig.push(shapeLyr);
                            shapeLyr.name = zoneName;
                            shapeLyr.comment = "LDE_ZONE|" + rigId;
                            shapeLyr.label = 10;
                            shapeLyr.guideLayer = true;
                            shapeLyr.parent = nullCtrl;
                            shapeLyr.property("ADBE Transform Group").property("ADBE Position").setValue([nullCtrl.width / 2, nullCtrl.height / 2]);
                            buildGuideZoneGeometry(shapeLyr);

                            var lightLyr = comp.layers.addLight(finalName, [comp.width / 2, comp.height / 2]);
                            createdForThisRig.push(lightLyr);
                            lightLyr.lightType = resolvedLightType;
                            lightLyr.label = 10;
                            lightLyr.comment = "LDE_LIGHT|" + rigId;

                            LDE_LinkManager.ensureControls(lightLyr, LDE_LinkManager.snapshot(lightLyr));

                            var lightOpts = lightLyr.property("ADBE Light Options Group");
                            if (lightOpts) {
                                if (lightOpts.property("ADBE Light Falloff Type")) lightOpts.property("ADBE Light Falloff Type").setValue(safeNum(settings.falloffType, 2));
                                if (lightOpts.property("ADBE Light Falloff Start")) lightOpts.property("ADBE Light Falloff Start").setValue(safeNum(settings.falloffRadius, 500));
                                if (lightOpts.property("ADBE Light Falloff Distance")) lightOpts.property("ADBE Light Falloff Distance").setValue(safeNum(settings.falloffDistance, 500));
                                if (isSpot) {
                                    if (lightOpts.property("ADBE Light Cone Angle")) lightOpts.property("ADBE Light Cone Angle").setValue(safeNum(settings.coneAngle, 45));
                                    if (lightOpts.property("ADBE Light Cone Feather")) lightOpts.property("ADBE Light Cone Feather").setValue(safeNum(settings.coneFeather, 50));
                                }
                            }

                            var posProp = lightLyr.property("ADBE Transform Group").property("ADBE Position");
                            var intProp = LDE_LinkManager.getTargetProp(lightLyr, "intensity");
                            var colProp = LDE_LinkManager.getTargetProp(lightLyr, "color");
                            var poiProp = isSpot ? lightLyr.property("ADBE Transform Group").property("ADBE Anchor Point") : null;
                            var targetPosProp = targetCtrl ? targetCtrl.property("ADBE Transform Group").property("ADBE Position") : null;
                            var nullPosProp = nullCtrl.property("ADBE Transform Group").property("ADBE Position");

                            var times = [], positions = [], lightZPositions = [], intensities = [];
                            var lightColors = [], nullColors = [], pois = [], targetPositions = [], nullPositions = [];

                            for (var f = 0; f < frames.length; f++) {
                                var fr = frames[f];
                                var timeVal = (typeof fr.time === "number" && isFinite(fr.time))
                                    ? fr.time
                                    : (safeNum(fr.frame, f) / (jsonFps || compFps));
                                var rgb = toPlainArray(fr.rgb);
                                if (rgb.length < 3) rgb = [1, 1, 1];
                                var intensityVal = safeNum(fr.intensity, 100);
                                var rawPos = toPlainArray(fr.position);
                                var px = safeNum(rawPos[0], comp.width / 2) * scaleX;
                                var py = safeNum(rawPos[1], comp.height / 2) * scaleY;
                                var pz = safeNum(rawPos[2], -250);

                                times.push(timeVal);
                                intensities.push(intensityVal);
                                lightColors.push(formatColorForProp(colProp, rgb));
                                nullColors.push([rgb[0], rgb[1], rgb[2], 1]);
                                nullPositions.push([px, py, 0]);
                                positions.push([px, py, pz]);
                                lightZPositions.push([comp.width / 2, comp.height / 2, pz]);

                                if (fr.targetPosition) {
                                    var rawTgt = toPlainArray(fr.targetPosition);
                                    var tPos = [
                                        safeNum(rawTgt[0], comp.width / 2) * scaleX,
                                        safeNum(rawTgt[1], comp.height / 2) * scaleY,
                                        safeNum(rawTgt[2], 0)
                                    ];
                                    if (poiProp) pois.push(tPos);
                                    if (targetPosProp) targetPositions.push(tPos);
                                }
                            }

                            if (times.length > 0) {
                                if (nullPosProp) nullPosProp.setValuesAtTimes(times, nullPositions);
                                if (dataColorProp) dataColorProp.setValuesAtTimes(times, nullColors);
                                if (targetPosProp && targetPositions.length === times.length) {
                                    targetPosProp.setValuesAtTimes(times, targetPositions);
                                }
                                if (isLinkedMode) {
                                    if (posProp) posProp.setValuesAtTimes(times, lightZPositions);
                                    LDE_LinkManager.link(lightLyr, nullCtrl, "System_ImportRig", rigId);
                                    posProp.expression = LDE_Core.Expressions.buildLightPositionFollow(nullCtrl.name);
                                    if (poiProp && targetCtrl) poiProp.expression = LDE_Core.Expressions.buildPointOfInterestFollow(targetCtrl.name);
                                } else {
                                    if (dataIntProp) dataIntProp.setValuesAtTimes(times, intensities);
                                    if (posProp) posProp.setValuesAtTimes(times, positions);
                                    if (intProp) intProp.setValuesAtTimes(times, intensities);
                                    if (colProp) colProp.setValuesAtTimes(times, lightColors);
                                    if (poiProp && pois.length === times.length) poiProp.setValuesAtTimes(times, pois);
                                }
                            }
                            successCount++;
                        } catch (rigErr) {
                            for (var rIdx = 0; rIdx < createdForThisRig.length; rIdx++) {
                                if (isValidLayer(createdForThisRig[rIdx])) {
                                    try {
                                        createdForThisRig[rIdx].locked = false;
                                        createdForThisRig[rIdx].remove();
                                    } catch (remErr) {}
                                }
                            }
                            rigErrors.push(rigErr.message || rigErr.toString());
                        }
                        state.progressBar.value = Math.min(100, Math.round(((s + 1) / sources.length) * 100));
                    }
                } finally { app.endUndoGroup(); }

                state.fldSearch.text = "";
                refreshUI(comp);
                if (rigErrors.length > 0) {
                    logStatus(state.lblStatus, "Imported " + successCount + "/" + sources.length + ". Error: " + rigErrors[0], true);
                } else {
                    logStatus(state.lblStatus, "Imported " + successCount + " light(s).", false);
                }
            } catch (e) {
                var errDesc = e && e.message ? e.message : e.toString();
                logStatus(state.lblStatus, "Couldn't import: " + errDesc, true);
            }
        };

        function updateFootageHint() {
            var comp = app.project ? app.project.activeItem : null;
            var hint = "Open a composition to begin.";
            if (comp instanceof CompItem) {
                var sel = comp.selectedLayers;
                var usable = (sel.length > 0 && sel[0] instanceof AVLayer && !sel[0].nullLayer && !isDataNullLayer(sel[0]) && !sel[0].guideLayer);
                hint = usable ? ("Footage: " + sel[0].name) : "Select a footage layer in the timeline.";
            }
            if (state.lblFootage.text !== hint) state.lblFootage.text = hint;
        }

        // ScriptUI has no selection events, so the panel catches up whenever the mouse enters it.
        function syncPanelWithProject() {
            try {
                var comp = app.project ? app.project.activeItem : null;
                var isComp = (comp instanceof CompItem);
                var compId = isComp ? comp.id : 0;
                if (compId !== state.lastCompId) {
                    state.lastCompId = compId;
                    refreshUI(isComp ? comp : null);
                }
                updateFootageHint();
            } catch (e) {}
        }

        myPanel.addEventListener("mouseover", syncPanelWithProject);
        tPanel.onChange = syncPanelWithProject;

        syncPanelWithProject();
        myPanel.layout.layout(true);
        return myPanel;
    }

    var panel = buildUI(thisObj);
    if (panel && (panel instanceof Window)) { panel.center(); panel.show(); }

})(this);
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const lerp = (start, end, amount) => start + (end - start) * amount;
  const easeInOut = (t) => t * t * (3 - 2 * t);
  const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // A tiny seeded generator keeps the first paint of both canvases deterministic.
  let seed = 20261230;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // ---------------------------------------------------------------------------
  // Range inputs: keep the filled-track colour in sync with the value.
  // ---------------------------------------------------------------------------

  const paintRange = (input) => {
    const min = Number(input.min);
    const max = Number(input.max);
    const value = Number(input.value);
    const percent = ((value - min) / (max - min)) * 100;
    input.style.setProperty("--val", `${percent}%`);
  };

  document.querySelectorAll('input[type="range"]').forEach((input) => {
    paintRange(input);
    input.addEventListener("input", () => paintRange(input));
  });

  function fitCanvas(canvas) {
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return null;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pixelWidth = Math.max(1, Math.round(rect.width * dpr));
    const pixelHeight = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w: rect.width, h: rect.height };
  }

  let flowOnscreen = true;
  let heatOnscreen = true;

  if ("IntersectionObserver" in window) {
    const visibility = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.target.id === "flowCanvas") flowOnscreen = entry.isIntersecting;
          if (entry.target.id === "heatCanvas") heatOnscreen = entry.isIntersecting;
        }
      },
      { rootMargin: "100px 0px" }
    );
    visibility.observe(document.getElementById("flowCanvas"));
    visibility.observe(document.getElementById("heatCanvas"));
  }

  // ---------------------------------------------------------------------------
  // Experiment 01 — a Venturi-like channel.
  // ---------------------------------------------------------------------------

  const flowCanvas = $("flowCanvas");
  const areaInput = $("areaInput");
  const speedInput = $("speedInput");
  const areaOut = $("areaOut");
  const speedOut = $("speedOut");
  const v2Out = $("v2Out");
  const dpOut = $("dpOut");
  const v2Note = $("v2Note");
  const flowTryBtn = $("flowTryBtn");

  const flow = {
    areaRatio: Number(areaInput.value),
    v1: Number(speedInput.value),
  };

  const flowParticles = Array.from({ length: 135 }, () => ({
    u: random(),
    lane: (random() * 2 - 1) * 0.94,
    glow: 0.82 + random() * 0.18,
  }));

  /**
   * Half-height of the channel at normalised streamwise position u.
   * The walls ease smoothly into a short, flat throat.
   */
  function flowHalfAt(u, h1, h2) {
    const a = 0.27;
    const b = 0.5;
    const c = 0.57;
    const d = 0.8;
    if (u <= a || u >= d) return h1;
    if (u < b) return lerp(h1, h2, easeInOut((u - a) / (b - a)));
    if (u <= c) return h2;
    return lerp(h2, h1, easeInOut((u - c) / (d - c)));
  }

  function traceChannel(ctx, x0, length, cy, h1, h2, steps = 72) {
    ctx.beginPath();
    for (let i = 0; i <= steps; i += 1) {
      const u = i / steps;
      const x = x0 + u * length;
      const y = cy - flowHalfAt(u, h1, h2);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    for (let i = steps; i >= 0; i -= 1) {
      const u = i / steps;
      const x = x0 + u * length;
      const y = cy + flowHalfAt(u, h1, h2);
      ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  function drawFlow(dt = 0) {
    const fitted = fitCanvas(flowCanvas);
    if (!fitted) return;
    const { ctx, w, h } = fitted;

    ctx.clearRect(0, 0, w, h);

    // Dark blueprint background.
    const background = ctx.createLinearGradient(0, 0, w, h);
    background.addColorStop(0, "#071c2e");
    background.addColorStop(0.52, "#061626");
    background.addColorStop(1, "#071a29");
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, w, h);

    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(115, 210, 255, 0.045)";
    for (let x = 34; x < w; x += 46) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, h);
      ctx.stroke();
    }
    for (let y = 30; y < h; y += 46) {
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(w, y + 0.5);
      ctx.stroke();
    }

    const x0 = w * 0.055;
    const x1 = w * 0.945;
    const length = x1 - x0;
    const cy = h * 0.5;
    const h1 = Math.min(h * 0.275, 104);
    const h2 = h1 * flow.areaRatio;
    const heightAt = (u) => flowHalfAt(u, h1, h2);

    // Advance the parcel positions. Each one uses the local speed factor h1 / h(u).
    if (dt > 0) {
      for (const particle of flowParticles) {
        const localSpeedPx = 74 * (flow.v1 / 2) * (h1 / heightAt(particle.u));
        particle.u += (localSpeedPx * dt) / length;
        if (particle.u > 1) particle.u -= 1;
      }
    }

    // Channel body.
    traceChannel(ctx, x0, length, cy, h1, h2);
    const body = ctx.createLinearGradient(x0, 0, x1, 0);
    body.addColorStop(0, "rgba(94, 228, 255, 0.05)");
    body.addColorStop(0.5, "rgba(94, 228, 255, 0.115)");
    body.addColorStop(1, "rgba(94, 228, 255, 0.05)");
    ctx.fillStyle = body;
    ctx.fill();

    ctx.save();
    traceChannel(ctx, x0, length, cy, h1, h2);
    ctx.clip();

    // Very faint streamlines help the eye see the contraction.
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(94, 228, 255, 0.105)";
    for (let lane = -0.8; lane <= 0.81; lane += 0.4) {
      ctx.beginPath();
      for (let i = 0; i <= 60; i += 1) {
        const u = i / 60;
        const x = x0 + u * length;
        const y = cy + lane * heightAt(u) * 0.82;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    ctx.lineCap = "round";
    ctx.globalCompositeOperation = "lighter";
    for (let index = 0; index < flowParticles.length; index += 1) {
      // Keep phones crisp and readable: the field is dense enough already.
      if (w < 480 && index % 2 === 0) continue;
      const particle = flowParticles[index];
      const localH = heightAt(particle.u);
      const ratio = h1 / localH;
      const speedPx = 74 * (flow.v1 / 2) * ratio;
      const heatFactor = clamp((ratio - 1) / 3, 0, 1);
      const hue = 190 - heatFactor * 135;
      const alpha = (0.38 + 0.4 * heatFactor) * particle.glow;
      const stretchPx = Math.min(42, Math.max(3, speedPx * 0.065));
      const startU = Math.max(0, particle.u - stretchPx / length);
      const x = x0 + particle.u * length;
      const y = cy + particle.lane * localH * 0.82;
      const xStart = x0 + startU * length;
      const yStart = cy + particle.lane * heightAt(startU) * 0.82;

      ctx.strokeStyle = `hsla(${hue.toFixed(0)}, 96%, ${64 + heatFactor * 13}%, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 1.1 + (1 - Math.abs(particle.lane)) * 1.45 + heatFactor * 0.65;
      ctx.beginPath();
      ctx.moveTo(xStart, yStart);
      ctx.lineTo(x, y);
      ctx.stroke();

      ctx.fillStyle = `hsla(${hue.toFixed(0)}, 96%, 86%, ${Math.min(0.95, alpha + 0.22).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(x, y, 1.05 + heatFactor * 0.75, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Pipe walls.
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = "rgba(116, 225, 255, 0.75)";
    ctx.shadowColor = "rgba(65, 203, 244, 0.42)";
    ctx.shadowBlur = 12;
    for (const direction of [-1, 1]) {
      ctx.beginPath();
      for (let i = 0; i <= 64; i += 1) {
        const u = i / 64;
        const x = x0 + u * length;
        const y = cy + direction * heightAt(u);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.shadowBlur = 0;

    // Tiny inlet / outlet ticks.
    ctx.strokeStyle = "rgba(94, 228, 255, 0.34)";
    ctx.lineWidth = 1;
    for (const x of [x0, x1]) {
      ctx.beginPath();
      ctx.moveTo(x, cy - h1 - 10);
      ctx.lineTo(x, cy + h1 + 10);
      ctx.stroke();
    }
  }

  function updateFlowUI() {
    const ratio = flow.areaRatio;
    const v2 = flow.v1 / ratio;
    const pressureDropKpa = (0.5 * 1000 * (v2 * v2 - flow.v1 * flow.v1)) / 1000;

    areaOut.textContent = `${ratio.toFixed(2)}×`;
    speedOut.textContent = `${flow.v1.toFixed(1)} m/s`;
    v2Out.textContent = v2.toFixed(1);
    dpOut.textContent = pressureDropKpa.toFixed(1);
    v2Note.textContent = `入口的 ${(v2 / flow.v1).toFixed(1)} 倍`;

    if (prefersReducedMotion) drawFlow(0);
  }

  areaInput.addEventListener("input", () => {
    flow.areaRatio = Number(areaInput.value);
    updateFlowUI();
  });

  speedInput.addEventListener("input", () => {
    flow.v1 = Number(speedInput.value);
    updateFlowUI();
  });

  flowTryBtn.addEventListener("click", () => {
    areaInput.value = "0.25";
    areaInput.dispatchEvent(new Event("input", { bubbles: true }));
    areaInput.focus({ preventScroll: true });
  });

  // ---------------------------------------------------------------------------
  // Experiment 02 — one-dimensional, steady conduction through a plane wall.
  // ---------------------------------------------------------------------------

  const heatCanvas = $("heatCanvas");
  const materialSelect = $("materialSelect");
  const materialNote = $("materialNote");
  const thickInput = $("thickInput");
  const tempInput = $("tempInput");
  const thickOut = $("thickOut");
  const tempOut = $("tempOut");
  const fluxOut = $("fluxOut");
  const fluxUnit = $("fluxUnit");
  const fluxNote = $("fluxNote");
  const resistanceOut = $("resistanceOut");
  const kOut = $("kOut");
  const materialNameOut = $("materialNameOut");
  const heatTryBtn = $("heatTryBtn");

  const MATERIALS = {
    copper: { name: "铜", k: 398, note: "铜是良导热体，自由电子很会“送热”。" },
    aluminum: { name: "铝", k: 237, note: "铝的导热也不错，轻巧又常用在散热器里。" },
    steel: { name: "钢", k: 45, note: "钢的导热比铜、铝弱，但比玻璃强很多。" },
    glass: { name: "玻璃", k: 1.0, note: "玻璃的导热能力比金属弱得多。" },
    wood: { name: "木材", k: 0.15, note: "木材里的空气和纤维让热量走得很慢。" },
    foam: { name: "保温泡沫", k: 0.04, note: "内部充满静止小气孔，是隔热高手。" },
  };

  const heat = {
    material: materialSelect.value,
    thickness: Number(thickInput.value),
    deltaT: Number(tempInput.value),
  };

  const heatParticles = Array.from({ length: 34 }, () => ({
    progress: random(),
  }));

  const superscripts = {
    "-": "⁻",
    0: "⁰",
    1: "¹",
    2: "²",
    3: "³",
    4: "⁴",
    5: "⁵",
    6: "⁶",
    7: "⁷",
    8: "⁸",
    9: "⁹",
  };

  function formatCompact(value, digits = 3) {
    if (!Number.isFinite(value) || value === 0) return "0";
    const absolute = Math.abs(value);
    if (absolute >= 0.001 && absolute < 100000) {
      return String(Number(value.toPrecision(digits)));
    }
    const exponent = Math.floor(Math.log10(absolute));
    const mantissa = value / 10 ** exponent;
    return `${mantissa.toFixed(2)}×10${String(exponent).split("").map((character) => superscripts[character] || character).join("")}`;
  }

  function formatConductivity(value) {
    if (value >= 10) return String(value);
    if (value >= 1) return value.toFixed(1);
    return value.toFixed(2);
  }

  function fluxDisplay(q) {
    if (q >= 1000) {
      const kw = q / 1000;
      const number = formatCompact(kw, 3);
      return {
        value: number,
        unit: "kW/m²",
        note: `1 m² 的墙每秒通过约 ${number} kJ 的热量`,
      };
    }
    const number = formatCompact(q, 3);
    return {
      value: number,
      unit: "W/m²",
      note: `1 m² 的墙每秒通过约 ${number} J 的热量`,
    };
  }

  function roundRectPath(ctx, x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + width, y, x + width, y + height, r);
    ctx.arcTo(x + width, y + height, x, y + height, r);
    ctx.arcTo(x, y + height, x, y, r);
    ctx.arcTo(x, y, x + width, y, r);
    ctx.closePath();
  }

  function drawHeat(dt = 0) {
    const fitted = fitCanvas(heatCanvas);
    if (!fitted) return;
    const { ctx, w, h } = fitted;
    const material = MATERIALS[heat.material];
    const flux = (material.k * heat.deltaT) / heat.thickness;
    const hotTemperature = 20 + heat.deltaT;
    const coldTemperature = 20;

    ctx.clearRect(0, 0, w, h);

    // Dark, slightly warmer-on-the-left backdrop.
    const background = ctx.createLinearGradient(0, 0, w, h);
    background.addColorStop(0, "#141522");
    background.addColorStop(0.52, "#071624");
    background.addColorStop(1, "#061c27");
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, w, h);

    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(255, 208, 167, 0.04)";
    for (let x = 34; x < w; x += 46) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, h);
      ctx.stroke();
    }
    for (let y = 30; y < h; y += 46) {
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(w, y + 0.5);
      ctx.stroke();
    }

    const padX = Math.max(15, w * 0.04);
    const wallTop = Math.max(58, h * 0.16);
    const plotAreaHeight = Math.max(70, h * 0.2);
    const wallBottom = h - plotAreaHeight - 12;
    const wallHeight = wallBottom - wallTop;
    const normalisedThickness = clamp((heat.thickness - 0.02) / (0.4 - 0.02), 0, 1);
    const minWidth = Math.max(46, w * 0.06);
    const maxWidth = Math.min(w * 0.44, 420);
    const wallWidth = lerp(minWidth, maxWidth, Math.pow(normalisedThickness, 0.72));
    const wallX = (w - wallWidth) / 2;
    const wallY = wallTop;

    // Soft thermal glow around each side.
    const hotGlow = ctx.createRadialGradient(
      wallX,
      wallY + wallHeight / 2,
      0,
      wallX,
      wallY + wallHeight / 2,
      Math.max(130, w * 0.24)
    );
    hotGlow.addColorStop(0, "rgba(255, 113, 61, 0.23)");
    hotGlow.addColorStop(1, "rgba(255, 113, 61, 0)");
    ctx.fillStyle = hotGlow;
    ctx.fillRect(0, 0, w, h);

    const coldGlow = ctx.createRadialGradient(
      wallX + wallWidth,
      wallY + wallHeight / 2,
      0,
      wallX + wallWidth,
      wallY + wallHeight / 2,
      Math.max(130, w * 0.24)
    );
    coldGlow.addColorStop(0, "rgba(70, 195, 232, 0.19)");
    coldGlow.addColorStop(1, "rgba(70, 195, 232, 0)");
    ctx.fillStyle = coldGlow;
    ctx.fillRect(0, 0, w, h);

    // Hot and cold boundary labels.
    ctx.textBaseline = "middle";
    ctx.font = '600 12px "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.textAlign = "left";
    ctx.fillStyle = "#ffcf9f";
    ctx.beginPath();
    ctx.arc(padX + 3, 25, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = "#ff9354";
    ctx.fill();
    ctx.fillStyle = "#ffcf9f";
    ctx.fillText(`热侧 ${hotTemperature}°C`, padX + 12, 25);

    ctx.textAlign = "right";
    ctx.fillStyle = "#9fe9ff";
    ctx.fillText(`冷侧 ${coldTemperature}°C`, w - padX - 12, 25);
    ctx.beginPath();
    ctx.arc(w - padX - 3, 25, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = "#5fe6ff";
    ctx.fill();

    // A small caption just above the wall.
    ctx.textAlign = "center";
    ctx.font = '600 11px "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillStyle = "rgba(228, 244, 255, 0.86)";
    ctx.fillText(`${material.name} · L = ${heat.thickness.toFixed(2)} m`, w / 2, wallTop - 12);

    // The wall itself: hot on the left, cold on the right.
    roundRectPath(ctx, wallX, wallY, wallWidth, wallHeight, Math.min(22, wallWidth * 0.34));
    const temperatureGradient = ctx.createLinearGradient(wallX, 0, wallX + wallWidth, 0);
    temperatureGradient.addColorStop(0, "#ff6a41");
    temperatureGradient.addColorStop(0.34, "#ffad5e");
    temperatureGradient.addColorStop(0.62, "#ffd88b");
    temperatureGradient.addColorStop(0.82, "#88dce2");
    temperatureGradient.addColorStop(1, "#48bad8");
    ctx.fillStyle = temperatureGradient;
    ctx.shadowColor = "rgba(255, 145, 79, 0.28)";
    ctx.shadowBlur = 32;
    ctx.fill();
    ctx.shadowBlur = 0;

    // Heat carriers moving from hot to cold.
    const activity = clamp((Math.log10(flux) - 0.8) / (5.38 - 0.8), 0, 1);
    const particleSpeed = 16 + 145 * activity;
    if (dt > 0) {
      for (const particle of heatParticles) {
        particle.progress = (particle.progress + (particleSpeed * dt) / wallWidth) % 1;
      }
    }

    ctx.save();
    roundRectPath(ctx, wallX, wallY, wallWidth, wallHeight, Math.min(22, wallWidth * 0.34));
    ctx.clip();

    ctx.lineCap = "round";
    ctx.globalCompositeOperation = "screen";
    const count = heatParticles.length;
    for (let index = 0; index < count; index += 1) {
      const particle = heatParticles[index];
      const lane = (index + 0.5) / count;
      const y = wallY + (0.07 + 0.86 * lane) * wallHeight;
      const x = wallX + particle.progress * wallWidth;
      const tail = Math.min(wallWidth * 0.44, 5 + 26 * activity);
      const tailX = Math.max(wallX, x - tail);
      const alpha = 0.17 + 0.56 * activity;

      ctx.strokeStyle = `rgba(255, 250, 224, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 1.15 + 0.8 * activity;
      ctx.beginPath();
      ctx.moveTo(tailX, y);
      ctx.lineTo(x, y);
      ctx.stroke();

      ctx.fillStyle = `rgba(255, 255, 238, ${Math.min(0.92, alpha + 0.16).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(x, y, 1.05 + 0.6 * activity, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // A light outline keeps the wall readable over the glow.
    roundRectPath(ctx, wallX, wallY, wallWidth, wallHeight, Math.min(22, wallWidth * 0.34));
    ctx.strokeStyle = "rgba(255, 255, 255, 0.27)";
    ctx.lineWidth = 1;
    ctx.stroke();

    // Temperature profile: a straight line for a homogeneous wall at steady state.
    const plotTop = wallBottom + 39;
    const plotBottom = h - 16;
    ctx.textAlign = "left";
    ctx.font = '500 11px "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillStyle = "rgba(185, 213, 236, 0.72)";
    ctx.fillText("温度沿厚度线性下降", wallX, wallBottom + 17);

    const profileGradient = ctx.createLinearGradient(wallX, 0, wallX + wallWidth, 0);
    profileGradient.addColorStop(0, "#ff9a5c");
    profileGradient.addColorStop(1, "#5fe6ff");
    ctx.strokeStyle = profileGradient;
    ctx.lineWidth = 2.3;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(wallX, plotTop);
    ctx.lineTo(wallX + wallWidth, plotBottom);
    ctx.stroke();

    ctx.fillStyle = "#ffbd87";
    ctx.beginPath();
    ctx.arc(wallX, plotTop, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#9fe9ff";
    ctx.beginPath();
    ctx.arc(wallX + wallWidth, plotBottom, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  function updateHeatUI() {
    const material = MATERIALS[heat.material];
    const flux = (material.k * heat.deltaT) / heat.thickness;
    const resistance = heat.thickness / material.k;
    const display = fluxDisplay(flux);

    thickOut.textContent = `${heat.thickness.toFixed(2)} m`;
    tempOut.textContent = `${Math.round(heat.deltaT)} K`;
    materialNote.textContent = material.note;
    fluxOut.textContent = display.value;
    fluxUnit.textContent = display.unit;
    fluxNote.textContent = display.note;
    resistanceOut.textContent = formatCompact(resistance, 3);
    kOut.textContent = formatConductivity(material.k);
    materialNameOut.textContent = material.name;

    if (prefersReducedMotion) drawHeat(0);
  }

  materialSelect.addEventListener("change", () => {
    heat.material = materialSelect.value;
    updateHeatUI();
  });

  thickInput.addEventListener("input", () => {
    heat.thickness = Number(thickInput.value);
    updateHeatUI();
  });

  tempInput.addEventListener("input", () => {
    heat.deltaT = Number(tempInput.value);
    updateHeatUI();
  });

  heatTryBtn.addEventListener("click", () => {
    // Toggle between the two extremes: a metal that conducts well, then foam.
    materialSelect.value = MATERIALS[heat.material].k > 1 ? "foam" : "copper";
    materialSelect.dispatchEvent(new Event("change", { bubbles: true }));
  });

  // ---------------------------------------------------------------------------
  // Initial paint and the shared animation loop.
  // ---------------------------------------------------------------------------

  updateFlowUI();
  updateHeatUI();
  drawFlow(0);
  drawHeat(0);

  let previousTime = performance.now();

  function frame(now) {
    const dt = Math.min((now - previousTime) / 1000, 0.05);
    previousTime = now;
    if (!prefersReducedMotion) {
      if (flowOnscreen) drawFlow(dt);
      if (heatOnscreen) drawHeat(dt);
      window.requestAnimationFrame(frame);
    }
  }

  if (!prefersReducedMotion) {
    window.requestAnimationFrame(frame);
  }

  window.addEventListener("resize", () => {
    if (prefersReducedMotion) {
      drawFlow(0);
      drawHeat(0);
    }
  });
})();

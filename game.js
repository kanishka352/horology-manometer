const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

const WIDTH = 960;
const HEIGHT = 540;

let lastTime = 0;
let elapsed = 0;

function update(dt) {
  elapsed += dt;
}

function render() {
  // Background
  ctx.fillStyle = "#1c2026";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  // Subtle brass frame border inside the canvas
  ctx.strokeStyle = "rgba(196, 160, 96, 0.35)";
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, WIDTH - 48, HEIGHT - 48);

  // Game title
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  ctx.fillStyle = "#d9b778";
  ctx.font = "bold 46px Georgia, serif";
  ctx.fillText("Horology Manometer", WIDTH / 2, HEIGHT / 2 - 22);

  ctx.fillStyle = "#a8b3c2";
  ctx.font = "600 26px Georgia, serif";
  ctx.fillText("G1412", WIDTH / 2, HEIGHT / 2 + 28);
}

function gameLoop(timestamp) {
  if (!lastTime) {
    lastTime = timestamp;
  }
  const dt = (timestamp - lastTime) / 1000;
  lastTime = timestamp;

  update(dt);
  render();

  requestAnimationFrame(gameLoop);
}

requestAnimationFrame(gameLoop);

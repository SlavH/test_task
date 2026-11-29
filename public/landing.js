/* AI Calling Agency — Landing Page JavaScript (Direction 3: Shader Studio) */
/* WebGL voice orb, scroll interactions, form handling */

// --- Voice Orb (Three.js) ---
function initVoiceOrb() {
  const canvas = document.getElementById('voice-orb');
  if (!canvas) return;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  // Sphere geometry with noise displacement
  const geometry = new THREE.IcosahedronGeometry(1.2, 3);
  const material = new THREE.MeshStandardMaterial({
    color: 0xd946ef,
    wireframe: true,
    transparent: true,
    opacity: 0.6,
  });
  const mesh = new THREE.Mesh(geometry, material);
  scene.add(mesh);

  // Point light
  const light = new THREE.PointLight(0x84cc16, 2, 10);
  light.position.set(2, 2, 2);
  scene.add(light);

  const ambientLight = new THREE.AmbientLight(0x404040, 0.5);
  scene.add(ambientLight);

  camera.position.z = 2.5;

  let time = 0;
  const vertices = geometry.attributes.position.array;
  const originalVertices = vertices.slice();

  function animate() {
    requestAnimationFrame(animate);
    time += 0.01;

    // Animate mesh: subtle rotation and vertex displacement
    mesh.rotation.x = time * 0.2;
    mesh.rotation.y = time * 0.3;
    mesh.rotation.z = time * 0.1;

    for (let i = 0; i < vertices.length; i += 3) {
      const offset = Math.sin(time + originalVertices[i] * 2) * 0.15;
      vertices[i] = originalVertices[i] + offset;
      vertices[i + 1] = originalVertices[i + 1] + Math.cos(time + originalVertices[i + 1] * 2) * 0.15;
      vertices[i + 2] = originalVertices[i + 2] + Math.sin(time + originalVertices[i + 2] * 2) * 0.15;
    }
    geometry.attributes.position.needsUpdate = true;
    geometry.computeVertexNormals();

    renderer.render(scene, camera);
  }

  animate();

  // Handle resize
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });
}

// --- Scroll morph animation ---
function initScrollMorph() {
  const cards = document.querySelectorAll('.scenario-card');

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.style.opacity = '1';
          entry.target.style.transform = 'translateY(0)';
        }
      });
    },
    { threshold: 0.15 }
  );

  cards.forEach((card, index) => {
    card.style.opacity = '0';
    card.style.transform = 'translateY(50px)';
    card.style.transition = `all 0.6s ease ${index * 0.1}s`;
    observer.observe(card);
  });
}

// --- Demo call button ---
function startDemoCall() {
  const btn = document.querySelector('.demo-btn');
  const status = document.querySelector('.demo-status');
  const placeholder = document.querySelector('.waveform-placeholder');

  btn.textContent = 'Calling...';
  btn.disabled = true;
  status.textContent = 'Connecting to Seda...';
  placeholder.style.background = 'linear-gradient(90deg, transparent 0%, var(--accent-lime) 50%, transparent 100%)';

  setTimeout(() => {
    btn.textContent = 'Call Connected';
    status.textContent = 'Seda is ready to help.';
    placeholder.style.background = 'linear-gradient(90deg, transparent 0%, var(--accent-magenta) 50%, transparent 100%)';
    setTimeout(() => {
      btn.textContent = 'Call Seda';
      btn.disabled = false;
      status.textContent = 'Ready to take your call';
      placeholder.style.background = 'linear-gradient(90deg, transparent 0%, var(--accent-cyan) 50%, transparent 100%)';
    }, 3000);
  }, 2000);
}

// --- Pilot form ---
function initPilotForm() {
  const form = document.querySelector('.pilot-form');
  if (!form) return;

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const btn = form.querySelector('.pilot-btn');
    const originalText = btn.textContent;
    btn.textContent = 'Submitting...';
    btn.disabled = true;

    setTimeout(() => {
      btn.textContent = 'Pilot Requested!';
      setTimeout(() => {
        btn.textContent = originalText;
        btn.disabled = false;
        form.reset();
      }, 2000);
    }, 1500);
  });
}

// --- Smooth scroll helper ---
function scrollToSection(selector) {
  const el = document.querySelector(selector);
  if (el) {
    el.scrollIntoView({ behavior: 'smooth' });
  }
}

// --- Initialize everything ---
document.addEventListener('DOMContentLoaded', () => {
  initVoiceOrb();
  initScrollMorph();
  initPilotForm();

  // Expose startDemoCall globally for inline handlers
  window.startDemoCall = startDemoCall;
  window.scrollToSection = scrollToSection;
});

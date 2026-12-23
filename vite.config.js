// Pre-bundle both entry points together so the dev server never loads three.js twice.
export default { optimizeDeps: { include: ['three', 'three/addons/loaders/GLTFLoader.js'] } };

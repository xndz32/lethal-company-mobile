// --- 1. SETUP GRÁFICO ---
const RENDER_SCALE = 0.6; // Reduz resolução para performance e estilo pixelado
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x050505, 0.2); // Neblina densa
scene.background = new THREE.Color(0x050505);

const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 50);
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
renderer.setSize(window.innerWidth * RENDER_SCALE, window.innerHeight * RENDER_SCALE, false);
renderer.domElement.style.width = "100%";
renderer.domElement.style.height = "100%";
document.body.appendChild(renderer.domElement);

// --- 2. GERADOR DE TEXTURAS (Sem imagens externas) ---
function createProceduralTexture(type) {
    const canvas = document.createElement('canvas');
    canvas.width = 128; canvas.height = 128;
    const ctx = canvas.getContext('2d');
    
    if(type === 'grid') { // Chão industrial
        ctx.fillStyle = '#1a1a1a'; ctx.fillRect(0,0,128,128);
        ctx.strokeStyle = '#333'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(0,0); ctx.lineTo(128,0); ctx.lineTo(128,128); ctx.stroke();
    } else if (type === 'rust') { // Paredes
        ctx.fillStyle = '#444'; ctx.fillRect(0,0,128,128);
        for(let i=0; i<500; i++) {
            ctx.fillStyle = Math.random() > 0.5 ? '#222' : '#553322';
            ctx.fillRect(Math.random()*128, Math.random()*128, 2, 2);
        }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.magFilter = THREE.NearestFilter; // Pixelado
    tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping;
    return tex;
}

const wallTex = createProceduralTexture('rust');
const floorTex = createProceduralTexture('grid');
floorTex.repeat.set(4, 4);

// Materiais
const matWall = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.8 });
const matFloor = new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.6 });
const matItem = new THREE.MeshStandardMaterial({ color: 0xaaaaaa, roughness: 0.4 });
const matScan = new THREE.MeshBasicMaterial({ color: 0x00ff00, wireframe: true, transparent: true, opacity: 0.5 });

// --- 3. MAPA PROCEDURAL ---
const mapSize = 20; // Tamanho da grade
const cellSize = 5; // Tamanho de cada bloco
const mapData = []; // 0 = vazio, 1 = parede
const objects = []; // Paredes para colisão
const items = []; // Itens coletáveis

// Gerar labirinto simples
for(let x=0; x<mapSize; x++) {
    mapData[x] = [];
    for(let z=0; z<mapSize; z++) {
        // Bordas fechadas
        if(x===0 || x===mapSize-1 || z===0 || z===mapSize-1) mapData[x][z] = 1;
        // Colunas aleatórias
        else if(Math.random() > 0.8) mapData[x][z] = 1;
        else mapData[x][z] = 0;
    }
}
// Limpar área inicial (spawn)
mapData[10][10] = 0; mapData[9][10] = 0; mapData[11][10] = 0;

// Construir Geometria
const wallGeo = new THREE.BoxGeometry(cellSize, 6, cellSize);
const floorGeo = new THREE.PlaneGeometry(cellSize, cellSize);

// Teto único grande para economizar draw calls
const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(100, 100), new THREE.MeshBasicMaterial({color:0x111111}));
ceiling.rotation.x = Math.PI / 2;
ceiling.position.y = 3;
scene.add(ceiling);

for(let x=0; x<mapSize; x++) {
    for(let z=0; z<mapSize; z++) {
        const posX = (x - mapSize/2) * cellSize;
        const posZ = (z - mapSize/2) * cellSize;

        // Chão em tudo
        const f = new THREE.Mesh(floorGeo, matFloor);
        f.rotation.x = -Math.PI/2;
        f.position.set(posX, -2, posZ);
        scene.add(f);

        if(mapData[x][z] === 1) {
            const w = new THREE.Mesh(wallGeo, matWall);
            w.position.set(posX, 1, posZ);
            scene.add(w);
            objects.push(w); // Adiciona colisão
        } else {
            // Chance de spawnar item
            if(Math.random() > 0.85) spawnItem(posX, posZ);
        }
    }
}

// --- 4. ITENS & INTERAÇÃO ---
function spawnItem(x, z) {
    // Formatos aleatórios para itens (motor, eixo, sucata)
    let geo;
    const r = Math.random();
    if(r < 0.33) geo = new THREE.BoxGeometry(0.5, 0.5, 0.8); // V-Type Engine
    else if(r < 0.66) geo = new THREE.CylinderGeometry(0.2, 0.2, 1); // Axle
    else geo = new THREE.ConeGeometry(0.3, 0.6, 8); // Flask

    const item = new THREE.Mesh(geo, matItem.clone());
    item.position.set(x + (Math.random()-0.5), -1.5, z + (Math.random()-0.5));
    item.rotation.set(Math.random(), Math.random(), Math.random());
    
    // Dados do Item
    item.userData = {
        type: 'scrap',
        value: Math.floor(Math.random() * 80) + 15,
        weight: Math.floor(Math.random() * 30) + 5
    };
    
    scene.add(item);
    items.push(item);
}

// --- 5. JOGADOR & CONTROLES ---
const player = {
    pos: new THREE.Vector3(0, 0, 0),
    rotY: 0,
    rotX: 0,
    weight: 0,
    lootValue: 0
};
camera.position.set(0, 0, 0);

// Lanterna
const flashLight = new THREE.SpotLight(0xffffff, 2, 25, 0.5, 0.5, 1);
flashLight.position.set(0,0,0);
scene.add(flashLight);
scene.add(flashLight.target);

// Estados de Controle
let moveState = 0; // 0=parado, 1=frente, -1=trás

// Touch para Olhar (Lado direito ou tela toda onde não tem botão)
let lastTouchX = 0;
let lastTouchY = 0;
const lookZone = document.getElementById('touch-look-zone');

lookZone.addEventListener('touchstart', (e) => {
    lastTouchX = e.touches[0].clientX;
    lastTouchY = e.touches[0].clientY;
});

lookZone.addEventListener('touchmove', (e) => {
    const touch = e.touches[0];
    const deltaX = touch.clientX - lastTouchX;
    const deltaY = touch.clientY - lastTouchY;
    
    // Sensibilidade
    player.rotY -= deltaX * 0.005;
    player.rotX -= deltaY * 0.005;
    player.rotX = Math.max(-1.4, Math.min(1.4, player.rotX)); // Limite cima/baixo

    lastTouchX = touch.clientX;
    lastTouchY = touch.clientY;
});

// Botões de Andar
const btnUp = document.getElementById('btn-up');
const btnDown = document.getElementById('btn-down');

btnUp.addEventListener('touchstart', (e) => { e.preventDefault(); moveState = 1; });
btnUp.addEventListener('touchend', (e) => { e.preventDefault(); moveState = 0; });

btnDown.addEventListener('touchstart', (e) => { e.preventDefault(); moveState = -1; });
btnDown.addEventListener('touchend', (e) => { e.preventDefault(); moveState = 0; });

// --- 6. MONSTRO (STALKER) ---
let monster = null;
let monsterAggro = false;
let gameTime = 0;

function spawnMonster() {
    if(monster) return;
    const geo = new THREE.CylinderGeometry(0.4, 0.4, 2, 8);
    const mat = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 1 });
    monster = new THREE.Mesh(geo, mat);
    
    // Olhos brilhantes
    const eyes = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.1, 0.1), new THREE.MeshBasicMaterial({color: 0xffffff}));
    eyes.position.set(0, 0.5, 0.2);
    monster.add(eyes);

    // Nasce longe
    monster.position.set(20, -1, 20); 
    scene.add(monster);
    
    document.getElementById('danger-alert').style.display = 'block';
    setTimeout(() => document.getElementById('danger-alert').style.display = 'none', 3000);
}

// --- 7. LÓGICA DO JOGO ---
const raycaster = new THREE.Raycaster();

function tryInteract() {
    raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
    const intersects = raycaster.intersectObjects(items);

    if(intersects.length > 0) {
        const hit = intersects[0];
        if(hit.distance < 4) {
            // Pegou item
            const item = hit.object;
            player.weight += item.userData.weight;
            player.lootValue += item.userData.value;
            
            // Atualiza HUD
            document.getElementById('stats-text').innerText = `PESO: ${player.weight} lb`;
            document.getElementById('loot-text').innerText = `VALOR: $${player.lootValue}`;
            
            // Remove do mundo
            scene.remove(item);
            items.splice(items.indexOf(item), 1);
        }
    }
}

let scanActive = false;
function triggerScan() {
    if(scanActive) return;
    scanActive = true;
    document.getElementById('scan-message').style.opacity = 1;
    
    // Som de scan (luz azul se expandindo)
    const pLight = new THREE.PointLight(0x00ffff, 1, 20);
    pLight.position.copy(camera.position);
    scene.add(pLight);

    // Highlight itens
    items.forEach(i => {
        if(i.position.distanceTo(camera.position) < 25) {
            i.material = matScan;
        }
    });

    setTimeout(() => {
        scanActive = false;
        document.getElementById('scan-message').style.opacity = 0;
        scene.remove(pLight);
        items.forEach(i => i.material = matItem);
    }, 2000);
}

const clock = new THREE.Clock();

function animate() {
    if(!camera) return;
    requestAnimationFrame(animate);
    const delta = clock.getDelta();
    gameTime += delta;

    // Spawnar monstro após 20 segundos
    if(gameTime > 20 && !monster) spawnMonster();

    // 1. Atualiza Câmera
    camera.rotation.set(player.rotX, player.rotY, 0, 'YXZ');
    
    // 2. Movimento com Colisão Simples
    if(moveState !== 0) {
        // Velocidade baseada no peso (quanto mais pesado, mais lento)
        const speed = (4.0 - (player.weight * 0.03)) * delta;
        const finalSpeed = Math.max(0.5 * delta, speed); // Nunca fica parado

        const dir = new THREE.Vector3();
        camera.getWorldDirection(dir);
        dir.y = 0; dir.normalize();

        const nextPos = camera.position.clone();
        if(moveState === 1) nextPos.addScaledVector(dir, finalSpeed);
        else nextPos.addScaledVector(dir, -finalSpeed * 0.6);

        // Verificar colisão (bounding box simples)
        let collided = false;
        
        // Limite do mapa
        if(nextPos.x < -45 || nextPos.x > 45 || nextPos.z < -45 || nextPos.z > 45) collided = true;

        if(!collided) camera.position.copy(nextPos);
    }

    // 3. Atualiza Lanterna
    flashLight.position.copy(camera.position);
    flashLight.target.position.set(
        camera.position.x - Math.sin(player.rotY),
        camera.position.y - Math.sin(player.rotX), // segue o olhar vertical
        camera.position.z - Math.cos(player.rotY)
    );
    flashLight.target.updateMatrixWorld();

    // 4. IA do Monstro
    if(monster) {
        const dist = monster.position.distanceTo(camera.position);
        
        // Morte
        if(dist < 1.5) {
            document.getElementById('game-over').style.display = 'flex';
            return; // Para o loop
        }

        // Persegue lentamente
        const dirToPlayer = new THREE.Vector3().subVectors(camera.position, monster.position).normalize();
        dirToPlayer.y = 0;
        
        // Mecânica de perseguição: Só anda se o jogador NÃO estiver olhando diretamente
        const playerDir = new THREE.Vector3();
        camera.getWorldDirection(playerDir);
        const angle = playerDir.angleTo(dirToPlayer); 
        
        if(Math.abs(angle) < 2.5 || dist < 5) {
            monster.lookAt(camera.position);
            monster.position.addScaledVector(dirToPlayer, 2.5 * delta); // Corre
        }
    }

    renderer.render(scene, camera);
}

animate();

// Ajuste de tela
window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth * RENDER_SCALE, window.innerHeight * RENDER_SCALE, false);
});

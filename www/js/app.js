const CATEGORIES = {
  single: { title: 'Single Brand Images', short: 'Single', addLabel: '+ Add Image', accept: 'image/*', empty: 'No single brand images yet.' },
  multi: { title: 'Multi Brand Images', short: 'Multi', addLabel: '+ Add Image', accept: 'image/*', empty: 'No multi brand images yet.' },
  mobile: { title: 'Mobile Brand Images', short: 'Mobile', addLabel: '+ Add Image', accept: 'image/*', empty: 'No mobile brand images yet.' },
  video: { title: 'Short Videos', short: 'Videos', addLabel: '+ Add Video', accept: 'video/*', empty: 'No short videos yet.' }
};

const EFFECTS = {
  slide: 'Slide',
  fade: 'Fade',
  zoom: 'Zoom In / Out',
  curl: 'Page Curl',
  none: 'No Effect'
};

let mediaCache = [];
let divisionsCache = [];
let doctorsCache = [];
let buyersCache = [];
let parcelsCache = [];
let paymentsCache = [];

let currentCategory = 'single';
let editingMediaId = null;
let selectedFile = null;
let previewUrl = null;
let objectUrls = [];
let toastTimer = null;

let brandCategory = 'all';
let brandSelection = new Set();
let brandEffect = localStorage.getItem('mr-brand-effect') || 'slide';

let ownerFormType = 'division';
let editingOwnerId = null;
let openMenuKey = null;

let manageOwnerType = 'division';
let manageOwnerId = null;
let manageCategory = 'all';
let manageSelection = [];
let dragIndex = null;

let currentBuyerId = null;
let editingBuyerId = null;
let editingParcelId = null;
let editingPaymentId = null;

let effectContext = { kind: 'brand', id: null };
let viewerItems = [];
let viewerIndex = 0;
let viewerEffect = 'slide';
let viewerUrl = null;
let touchStartX = null;

const $ = id => document.getElementById(id);

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function makeId(prefix = 'id') {
  if (window.crypto && crypto.randomUUID) return prefix + '-' + crypto.randomUUID();
  return prefix + '-' + Date.now() + '-' + Math.random().toString(16).slice(2);
}

function formatMoney(value) {
  const number = Number(value || 0);
  const sign = number < 0 ? '-' : '';
  return sign + '₹' + Math.abs(number).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function todayValue() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function formatDate(value) {
  if (!value) return '';
  const date = new Date(value + 'T00:00:00');
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function mediaTitle(item) {
  if (!item) return 'Media';
  if (item.category === 'single') return item.brandName || 'Single Brand Image';
  return item.note || item.fileName || CATEGORIES[item.category]?.title || 'Media';
}

function mediaSubtitle(item) {
  if (!item) return '';
  if (item.category === 'single') {
    return [item.drugName, item.note].filter(Boolean).join(' • ');
  }
  return item.fileName || CATEGORIES[item.category]?.title || '';
}

function sortByName(items, getter) {
  return items.sort((a, b) => String(getter(a) || '').localeCompare(String(getter(b) || ''), undefined, { sensitivity: 'base' }));
}

async function refreshAll() {
  try {
    [mediaCache, divisionsCache, doctorsCache, buyersCache, parcelsCache, paymentsCache] = await Promise.all([
      MRDB.getAll('media'),
      MRDB.getAll('divisions'),
      MRDB.getAll('doctors'),
      MRDB.getAll('buyers'),
      MRDB.getAll('parcels'),
      MRDB.getAll('payments')
    ]);

    sortByName(mediaCache, mediaTitle);
    sortByName(divisionsCache, item => item.name);
    sortByName(doctorsCache, item => item.name);
    sortByName(buyersCache, item => item.name);
    parcelsCache.sort((a, b) => String(b.date).localeCompare(String(a.date)) || b.createdAt - a.createdAt);
    paymentsCache.sort((a, b) => String(b.date).localeCompare(String(a.date)) || b.createdAt - a.createdAt);

    const validMediaIds = new Set(mediaCache.map(item => item.id));
    brandSelection = new Set([...brandSelection].filter(id => validMediaIds.has(id)));
  } catch (error) {
    console.error(error);
    showToast('Local storage could not be opened.');
  }
}

function openScreen(screenId) {
  document.querySelectorAll('.screen').forEach(screen => screen.classList.remove('active'));
  const screen = $(screenId);
  if (screen) screen.classList.add('active');
  window.scrollTo(0, 0);
}

function quitApp() {
  const appPlugin = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App;
  if (appPlugin && appPlugin.exitApp) {
    appPlugin.exitApp();
  } else {
    showToast('Quit will work inside the Android app.');
  }
}

function showToast(message) {
  const toast = $('toast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2800);
}

function clearObjectUrls() {
  objectUrls.forEach(url => URL.revokeObjectURL(url));
  objectUrls = [];
}

function mediaPreviewHtml(item) {
  if (!item || !item.blob) return '<span>No preview</span>';
  const url = URL.createObjectURL(item.blob);
  objectUrls.push(url);
  if ((item.fileType || '').startsWith('video/')) {
    return `<video src="${url}" preload="metadata" muted playsinline></video>`;
  }
  return `<img src="${url}" alt="">`;
}

function renderTabs(containerId, activeCategory, handlerName) {
  const tabs = [
    ['all', 'All'],
    ['single', 'Single'],
    ['multi', 'Multi'],
    ['mobile', 'Mobile'],
    ['video', 'Videos']
  ];
  $(containerId).innerHTML = tabs.map(([value, label]) => `
    <button class="tab ${activeCategory === value ? 'active' : ''}" onclick="${handlerName}('${value}')">${label}</button>
  `).join('');
}

function filteredMedia(category, query) {
  const q = String(query || '').trim().toLowerCase();
  return mediaCache.filter(item => {
    if (category !== 'all' && item.category !== category) return false;
    if (!q) return true;
    return [item.brandName, item.drugName, item.note, item.fileName]
      .join(' ')
      .toLowerCase()
      .includes(q);
  });
}

function selectCardHtml(item, selected, onclick) {
  return `
    <article class="select-card ${selected ? 'selected' : ''}" onclick="${onclick}">
      <div class="select-preview">${mediaPreviewHtml(item)}</div>
      <span class="select-check">✓</span>
      <div class="select-info">
        <h3>${escapeHtml(mediaTitle(item))}</h3>
        <p>${escapeHtml(mediaSubtitle(item))}</p>
        <span class="category-pill">${escapeHtml(CATEGORIES[item.category]?.short || item.category)}</span>
      </div>
    </article>
  `;
}

function emptyHtml(icon, message, buttonText = '', onclick = '') {
  return `
    <div class="empty">
      <div class="empty-icon">${icon}</div>
      <p>${escapeHtml(message)}</p>
      ${buttonText ? `<button class="primary" onclick="${onclick}">${escapeHtml(buttonText)}</button>` : ''}
    </div>
  `;
}

async function openPresentationHome() {
  await refreshAll();
  renderCounts();
  openScreen('presentationScreen');
}

async function openSettings() {
  await refreshAll();
  renderCounts();
  openScreen('settingsScreen');
}

function renderCounts() {
  Object.keys(CATEGORIES).forEach(category => {
    const element = $('count-' + category);
    if (!element) return;
    const count = mediaCache.filter(item => item.category === category).length;
    element.textContent = count + (count === 1 ? ' item' : ' items');
  });
}

/* BRAND SELECTOR */
async function openBrandSelector() {
  await refreshAll();
  renderBrandSelector();
  openScreen('brandSelectorScreen');
}

function setBrandCategory(category) {
  brandCategory = category;
  renderBrandSelector();
}

function renderBrandSelector() {
  renderTabs('brandTabs', brandCategory, 'setBrandCategory');
  clearObjectUrls();
  const items = filteredMedia(brandCategory, $('brandSearch').value);

  if (!mediaCache.length) {
    $('brandGrid').innerHTML = emptyHtml('🖼️', 'No media added yet. Add images or videos from Settings.', 'Open Settings', 'openSettings()');
  } else if (!items.length) {
    $('brandGrid').innerHTML = emptyHtml('🔍', 'No matching media found.');
  } else {
    $('brandGrid').innerHTML = items.map(item =>
      selectCardHtml(item, brandSelection.has(item.id), `toggleBrandSelection('${item.id}')`)
    ).join('');
  }

  $('brandSelectedCount').textContent = brandSelection.size + ' selected';
}

function toggleBrandSelection(id) {
  if (brandSelection.has(id)) brandSelection.delete(id);
  else brandSelection.add(id);
  renderBrandSelector();
}

function startBrandPresentation() {
  const items = [...brandSelection]
    .map(id => mediaCache.find(item => item.id === id))
    .filter(Boolean);

  if (!items.length) {
    showToast('Select at least one image or video.');
    return;
  }
  openViewer(items, 'Brand Selector', brandEffect);
}

/* DIVISIONS AND DOCTORS */
function ownerCache(type) {
  return type === 'division' ? divisionsCache : doctorsCache;
}

function ownerStore(type) {
  return type === 'division' ? 'divisions' : 'doctors';
}

async function openDivisions() {
  await refreshAll();
  openMenuKey = null;
  renderDivisions();
  openScreen('divisionScreen');
}

async function openDoctors() {
  await refreshAll();
  openMenuKey = null;
  renderDoctors();
  openScreen('doctorScreen');
}

function ownerCardHtml(type, owner) {
  const isDivision = type === 'division';
  const icon = isDivision ? '🗂️' : '🧑‍⚕️';
  const subtitle = isDivision
    ? 'Tap card to start presentation'
    : [owner.speciality, owner.clinic, owner.location].filter(Boolean).join(' • ') || 'Tap card to start presentation';
  const menuKey = type + ':' + owner.id;
  const mediaCount = (owner.mediaIds || []).filter(id => mediaCache.some(item => item.id === id)).length;

  return `
    <article class="owner-card ${isDivision ? 'green' : 'purple'}" onclick="presentOwner('${type}', '${owner.id}')">
      <div class="owner-icon">${icon}</div>
      <div class="owner-copy">
        <h3>${escapeHtml(owner.name)}</h3>
        <p>${escapeHtml(subtitle)}</p>
        <div class="owner-meta">
          <span>${mediaCount} media</span>
          <span>${escapeHtml(EFFECTS[owner.effect] || 'Slide')}</span>
        </div>
      </div>
      <button class="gear-btn" aria-label="Settings" onclick="toggleOwnerMenu(event, '${type}', '${owner.id}')">⚙️</button>
      ${openMenuKey === menuKey ? `
        <div class="card-menu" onclick="event.stopPropagation()">
          <button onclick="openManageImages('${type}', '${owner.id}')">🖼️ Manage Images</button>
          <button onclick="openEffectPicker('${type}', '${owner.id}')">✨ Select Effect</button>
          <button onclick="openOwnerForm('${type}', '${owner.id}')">✏️ Edit Details</button>
          <button class="danger" onclick="deleteOwner('${type}', '${owner.id}')">🗑️ Delete</button>
        </div>
      ` : ''}
    </article>
  `;
}

function renderDivisions() {
  const query = $('divisionSearch').value.trim().toLowerCase();
  const items = divisionsCache.filter(item => item.name.toLowerCase().includes(query));
  $('divisionList').innerHTML = items.length
    ? items.map(item => ownerCardHtml('division', item)).join('')
    : emptyHtml('🗂️', divisionsCache.length ? 'No matching division found.' : 'No divisions yet.', 'Create Division', "openOwnerForm('division')");
}

function renderDoctors() {
  const query = $('doctorSearch').value.trim().toLowerCase();
  const items = doctorsCache.filter(item =>
    [item.name, item.speciality, item.clinic, item.location].join(' ').toLowerCase().includes(query)
  );
  $('doctorList').innerHTML = items.length
    ? items.map(item => ownerCardHtml('doctor', item)).join('')
    : emptyHtml('🧑‍⚕️', doctorsCache.length ? 'No matching doctor found.' : 'No doctors yet.', 'Add Doctor', "openOwnerForm('doctor')");
}

function toggleOwnerMenu(event, type, id) {
  event.stopPropagation();
  const key = type + ':' + id;
  openMenuKey = openMenuKey === key ? null : key;
  if (type === 'division') renderDivisions();
  else renderDoctors();
}

function presentOwner(type, id) {
  const owner = ownerCache(type).find(item => item.id === id);
  if (!owner) return;
  const items = (owner.mediaIds || [])
    .map(mediaId => mediaCache.find(item => item.id === mediaId))
    .filter(Boolean);

  if (!items.length) {
    showToast('No images assigned yet. Add images from the gear button.');
    openManageImages(type, id);
    return;
  }
  openViewer(items, owner.name, owner.effect || 'slide');
}

function openOwnerForm(type, id = null) {
  ownerFormType = type;
  editingOwnerId = id;
  openMenuKey = null;
  const owner = id ? ownerCache(type).find(item => item.id === id) : null;
  const isDivision = type === 'division';

  $('ownerForm').reset();
  $('ownerFormTitle').textContent = owner
    ? (isDivision ? 'Edit Division' : 'Edit Doctor')
    : (isDivision ? 'Create Division' : 'Add Doctor');
  $('ownerFormSubtitle').textContent = isDivision
    ? 'Create a division folder for presentation.'
    : 'Create a doctor-wise presentation folder.';
  $('ownerNameLabel').textContent = isDivision ? 'Division Name' : 'Doctor Name';
  $('ownerName').placeholder = isDivision ? 'Example: Cardiology' : 'Example: Dr. Sharma';
  $('doctorFields').style.display = isDivision ? 'none' : 'block';
  $('ownerSaveBtn').textContent = owner ? 'Save Changes' : 'Save';

  if (owner) {
    $('ownerName').value = owner.name || '';
    $('doctorSpeciality').value = owner.speciality || '';
    $('doctorClinic').value = owner.clinic || '';
    $('doctorLocation').value = owner.location || '';
    $('ownerEffect').value = owner.effect || 'slide';
  }

  openScreen('ownerFormScreen');
}

function backFromOwnerForm() {
  if (ownerFormType === 'division') openDivisions();
  else openDoctors();
}

async function saveOwner(event) {
  event.preventDefault();
  const name = $('ownerName').value.trim();
  if (!name) {
    showToast(ownerFormType === 'division' ? 'Division Name is required.' : 'Doctor Name is required.');
    return;
  }

  const existing = editingOwnerId
    ? ownerCache(ownerFormType).find(item => item.id === editingOwnerId)
    : null;

  const record = {
    id: existing ? existing.id : makeId(ownerFormType),
    name,
    speciality: ownerFormType === 'doctor' ? $('doctorSpeciality').value.trim() : '',
    clinic: ownerFormType === 'doctor' ? $('doctorClinic').value.trim() : '',
    location: ownerFormType === 'doctor' ? $('doctorLocation').value.trim() : '',
    effect: $('ownerEffect').value,
    mediaIds: existing ? (existing.mediaIds || []) : [],
    createdAt: existing ? existing.createdAt : Date.now(),
    updatedAt: Date.now()
  };

  try {
    await MRDB.put(ownerStore(ownerFormType), record);
    await refreshAll();
    showToast(existing ? 'Changes saved.' : (ownerFormType === 'division' ? 'Division created.' : 'Doctor added.'));
    backFromOwnerForm();
  } catch (error) {
    showToast('Could not save. Please try again.');
  }
}

async function deleteOwner(type, id) {
  const owner = ownerCache(type).find(item => item.id === id);
  if (!owner || !confirm('Delete ' + owner.name + '? Media library items will not be deleted.')) return;

  try {
    await MRDB.delete(ownerStore(type), id);
    openMenuKey = null;
    await refreshAll();
    if (type === 'division') renderDivisions();
    else renderDoctors();
    showToast('Deleted.');
  } catch (error) {
    showToast('Could not delete. Please try again.');
  }
}

/* MANAGE IMAGES */
async function openManageImages(type, id) {
  await refreshAll();
  manageOwnerType = type;
  manageOwnerId = id;
  manageCategory = 'all';
  openMenuKey = null;
  const owner = ownerCache(type).find(item => item.id === id);
  if (!owner) return;

  const validIds = new Set(mediaCache.map(item => item.id));
  manageSelection = (owner.mediaIds || []).filter(mediaId => validIds.has(mediaId));
  $('manageTitle').textContent = 'Manage Images';
  $('manageSearch').value = '';
  renderManageImages();
  openScreen('manageImagesScreen');
}

function backFromManageImages() {
  if (manageOwnerType === 'division') openDivisions();
  else openDoctors();
}

function setManageCategory(category) {
  manageCategory = category;
  renderManageImages();
}

function renderManageImages() {
  const owner = ownerCache(manageOwnerType).find(item => item.id === manageOwnerId);
  if (owner) $('manageTitle').textContent = owner.name + ' Images';

  renderTabs('manageTabs', manageCategory, 'setManageCategory');
  clearObjectUrls();

  const selectedItems = manageSelection
    .map(id => mediaCache.find(item => item.id === id))
    .filter(Boolean);

  $('selectedOrderList').innerHTML = selectedItems.length
    ? selectedItems.map((item, index) => `
      <div class="order-card" draggable="true"
        ondragstart="dragStart(event, ${index})"
        ondragover="event.preventDefault()"
        ondrop="dropSelected(event, ${index})"
        ondragend="this.classList.remove('dragging')">
        <div class="drag-handle">⠿</div>
        <div class="order-thumb">${mediaPreviewHtml(item)}</div>
        <div class="order-copy">
          <strong>${index + 1}. ${escapeHtml(mediaTitle(item))}</strong>
          <small>${escapeHtml(CATEGORIES[item.category]?.title || '')}</small>
        </div>
        <div class="order-actions">
          <button onclick="moveSelected(${index}, -1)" aria-label="Move up">↑</button>
          <button onclick="moveSelected(${index}, 1)" aria-label="Move down">↓</button>
          <button class="remove" onclick="removeSelected(${index})" aria-label="Remove">×</button>
        </div>
      </div>
    `).join('')
    : emptyHtml('🖼️', 'No media selected yet. Select from the library below.');

  const items = filteredMedia(manageCategory, $('manageSearch').value);
  $('manageGrid').innerHTML = !mediaCache.length
    ? emptyHtml('🖼️', 'Media library is empty. Add media from Settings first.', 'Open Settings', 'openSettings()')
    : items.length
      ? items.map(item => selectCardHtml(item, manageSelection.includes(item.id), `toggleManageMedia('${item.id}')`)).join('')
      : emptyHtml('🔍', 'No matching media found.');

  $('manageSelectedCount').textContent = manageSelection.length + ' selected';
}

function toggleManageMedia(id) {
  if (manageSelection.includes(id)) {
    manageSelection = manageSelection.filter(itemId => itemId !== id);
  } else {
    manageSelection.push(id);
  }
  renderManageImages();
}

function moveSelected(index, direction) {
  const target = index + direction;
  if (target < 0 || target >= manageSelection.length) return;
  [manageSelection[index], manageSelection[target]] = [manageSelection[target], manageSelection[index]];
  renderManageImages();
}

function removeSelected(index) {
  manageSelection.splice(index, 1);
  renderManageImages();
}

function dragStart(event, index) {
  dragIndex = index;
  event.currentTarget.classList.add('dragging');
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
}

function dropSelected(event, targetIndex) {
  event.preventDefault();
  if (dragIndex === null || dragIndex === targetIndex) return;
  const [moved] = manageSelection.splice(dragIndex, 1);
  manageSelection.splice(targetIndex, 0, moved);
  dragIndex = null;
  renderManageImages();
}

async function saveAssignments() {
  const owner = ownerCache(manageOwnerType).find(item => item.id === manageOwnerId);
  if (!owner) return;

  try {
    await MRDB.put(ownerStore(manageOwnerType), {
      ...owner,
      mediaIds: [...manageSelection],
      updatedAt: Date.now()
    });
    await refreshAll();
    showToast('Images saved in presentation order.');
    backFromManageImages();
  } catch (error) {
    showToast('Could not save images. Please try again.');
  }
}

/* EFFECT PICKER */
function currentEffectValue() {
  if (effectContext.kind === 'brand') return brandEffect;
  const owner = ownerCache(effectContext.kind).find(item => item.id === effectContext.id);
  return owner?.effect || 'slide';
}

function openEffectPicker(kind, id = null) {
  effectContext = { kind, id };
  openMenuKey = null;
  const current = currentEffectValue();
  $('effectOptions').innerHTML = Object.entries(EFFECTS).map(([value, label]) => `
    <button class="effect-option ${current === value ? 'selected' : ''}" onclick="chooseEffect('${value}')">
      <span>${label}</span><span>${current === value ? '✓' : '›'}</span>
    </button>
  `).join('');
  $('effectModal').classList.add('open');
  $('effectModal').setAttribute('aria-hidden', 'false');
}

function closeEffectPicker() {
  $('effectModal').classList.remove('open');
  $('effectModal').setAttribute('aria-hidden', 'true');
}

async function chooseEffect(effect) {
  try {
    if (effectContext.kind === 'brand') {
      brandEffect = effect;
      localStorage.setItem('mr-brand-effect', effect);
    } else {
      const owner = ownerCache(effectContext.kind).find(item => item.id === effectContext.id);
      if (owner) {
        await MRDB.put(ownerStore(effectContext.kind), { ...owner, effect, updatedAt: Date.now() });
        await refreshAll();
        if (effectContext.kind === 'division') renderDivisions();
        else renderDoctors();
      }
    }
    closeEffectPicker();
    showToast(EFFECTS[effect] + ' effect selected.');
  } catch (error) {
    showToast('Could not save effect.');
  }
}

/* SETTINGS MEDIA LIBRARY */
async function openCategory(category) {
  currentCategory = category;
  await refreshAll();
  $('mediaTitle').textContent = CATEGORIES[category].title;
  $('addMediaBtn').textContent = CATEGORIES[category].addLabel;
  $('mediaSearch').value = '';
  $('mediaSearch').placeholder = category === 'single' ? 'Search brand or drug name' : 'Search note';
  renderMediaList();
  openScreen('mediaListScreen');
}

function renderMediaList() {
  clearObjectUrls();
  const items = filteredMedia(currentCategory, $('mediaSearch').value);

  if (!items.length) {
    $('mediaList').innerHTML = emptyHtml('▧', CATEGORIES[currentCategory].empty, CATEGORIES[currentCategory].addLabel, 'openMediaForm()');
    return;
  }

  $('mediaList').innerHTML = items.map(item => {
    const details = item.category === 'single'
      ? `
        <h3>${escapeHtml(item.brandName)}</h3>
        <p class="drug-name">${escapeHtml(item.drugName)}</p>
        <p class="price-line">Selling ${formatMoney(item.sellingPrice)} per pack</p>
        <p class="price-line">Actual ${formatMoney(item.actualPrice)} per pack</p>
        ${item.note ? `<p class="note-text">${escapeHtml(item.note)}</p>` : ''}
      `
      : `
        <h3>${escapeHtml(item.note || 'No note')}</h3>
        <p class="drug-name">${escapeHtml(item.fileName || '')}</p>
      `;

    return `
      <article class="media-card">
        <div class="media-preview">${mediaPreviewHtml(item)}</div>
        <div class="media-info">${details}</div>
        <div class="media-actions">
          <button onclick="openMediaForm('${item.id}')">Edit</button>
          <button class="danger" onclick="deleteMediaItem('${item.id}')" aria-label="Delete">Delete</button>
        </div>
      </article>
    `;
  }).join('');
}

function showPreviewBlob(blob, fileType) {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = null;

  if (!blob) {
    $('filePreview').innerHTML = '<span>No file selected</span>';
    return;
  }

  previewUrl = URL.createObjectURL(blob);
  $('filePreview').innerHTML = (fileType || '').startsWith('video/')
    ? `<video src="${previewUrl}" controls playsinline></video>`
    : `<img src="${previewUrl}" alt="">`;
}

function openMediaForm(id = null) {
  editingMediaId = id;
  selectedFile = null;
  $('mediaForm').reset();

  const config = CATEGORIES[currentCategory];
  const existing = id ? mediaCache.find(item => item.id === id) : null;

  $('formTitle').textContent = existing ? 'Edit ' + config.title : config.addLabel.replace('+ ', '');
  $('saveMediaBtn').textContent = existing ? 'Save Changes' : 'Save';
  $('mediaFile').accept = config.accept;
  $('fileLabel').textContent = currentCategory === 'video' ? 'Upload Video' : 'Upload Image';
  $('singleFields').style.display = currentCategory === 'single' ? 'block' : 'none';

  if (existing) {
    $('brandName').value = existing.brandName || '';
    $('drugName').value = existing.drugName || '';
    $('sellingPrice').value = existing.sellingPrice ?? '';
    $('actualPrice').value = existing.actualPrice ?? '';
    $('mediaNote').value = existing.note || '';
    showPreviewBlob(existing.blob, existing.fileType);
  } else {
    showPreviewBlob(null, '');
  }

  openScreen('mediaFormScreen');
}

function handleFileChange(event) {
  const file = event.target.files[0];
  if (!file) return;

  const expected = currentCategory === 'video' ? 'video/' : 'image/';
  if (!file.type.startsWith(expected)) {
    event.target.value = '';
    showToast(currentCategory === 'video' ? 'Please select a video file.' : 'Please select an image file.');
    return;
  }

  if (currentCategory === 'video') {
    const video = document.createElement('video');
    const url = URL.createObjectURL(file);
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      URL.revokeObjectURL(url);
      if (video.duration > 30) {
        selectedFile = null;
        event.target.value = '';
        showPreviewBlob(null, '');
        showToast('Video must be 30 seconds or less.');
        return;
      }
      selectedFile = file;
      showPreviewBlob(file, file.type);
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      showToast('This video could not be read.');
    };
    video.src = url;
    return;
  }

  selectedFile = file;
  showPreviewBlob(file, file.type);
}

async function saveMedia(event) {
  event.preventDefault();
  const existing = editingMediaId ? mediaCache.find(item => item.id === editingMediaId) : null;
  const brandName = $('brandName').value.trim();
  const drugName = $('drugName').value.trim();
  const sellingPrice = Number($('sellingPrice').value);
  const actualPrice = Number($('actualPrice').value);
  const note = $('mediaNote').value.trim();

  if (!existing && !selectedFile) {
    showToast(currentCategory === 'video' ? 'Please select a video.' : 'Please select an image.');
    return;
  }

  if (currentCategory === 'single') {
    if (!brandName) return showToast('Brand Name is required.');
    if (!drugName) return showToast('Drug Name is required.');
    if (!Number.isFinite(sellingPrice) || sellingPrice < 0) return showToast('Enter a valid Selling Price.');
    if (!Number.isFinite(actualPrice) || actualPrice < 0) return showToast('Enter a valid Actual Price.');
  }

  const record = {
    id: existing ? existing.id : makeId('media'),
    category: currentCategory,
    brandName: currentCategory === 'single' ? brandName : '',
    drugName: currentCategory === 'single' ? drugName : '',
    sellingPrice: currentCategory === 'single' ? sellingPrice : 0,
    actualPrice: currentCategory === 'single' ? actualPrice : 0,
    note,
    blob: selectedFile || existing.blob,
    fileName: selectedFile ? selectedFile.name : existing.fileName,
    fileType: selectedFile ? selectedFile.type : existing.fileType,
    createdAt: existing ? existing.createdAt : Date.now(),
    updatedAt: Date.now()
  };

  try {
    await MRDB.put('media', record);
    await refreshAll();
    renderCounts();
    renderMediaList();
    openScreen('mediaListScreen');
    showToast(existing ? 'Changes saved.' : 'Media added.');
  } catch (error) {
    showToast('Could not save. Please try again.');
  }
}

async function deleteMediaItem(id) {
  const item = mediaCache.find(media => media.id === id);
  if (!item || !confirm('Delete ' + mediaTitle(item) + '? It will also be removed from divisions and doctors.')) return;

  try {
    await MRDB.delete('media', id);

    for (const owner of divisionsCache) {
      if ((owner.mediaIds || []).includes(id)) {
        await MRDB.put('divisions', { ...owner, mediaIds: owner.mediaIds.filter(mediaId => mediaId !== id) });
      }
    }
    for (const owner of doctorsCache) {
      if ((owner.mediaIds || []).includes(id)) {
        await MRDB.put('doctors', { ...owner, mediaIds: owner.mediaIds.filter(mediaId => mediaId !== id) });
      }
    }

    brandSelection.delete(id);
    await refreshAll();
    renderCounts();
    renderMediaList();
    showToast('Deleted.');
  } catch (error) {
    showToast('Could not delete. Please try again.');
  }
}

async function backToMediaList() {
  await refreshAll();
  renderMediaList();
  openScreen('mediaListScreen');
}

/* SALES MANAGEMENT */
function buyerTotals(buyerId) {
  const parcels = parcelsCache.filter(item => item.buyerId === buyerId);
  const payments = paymentsCache.filter(item => item.buyerId === buyerId);
  const incoming = parcels.reduce((sum, item) => sum + Number(item.totalSelling || 0), 0);
  const cost = parcels.reduce((sum, item) => sum + Number(item.totalCost || 0), 0);
  const received = payments.reduce((sum, item) => sum + Number(item.amount || 0), 0);
  return {
    parcels,
    payments,
    incoming,
    cost,
    received,
    outstanding: incoming - received,
    profit: incoming - cost
  };
}

function allSalesTotals() {
  const incoming = parcelsCache.reduce((sum, item) => sum + Number(item.totalSelling || 0), 0);
  const cost = parcelsCache.reduce((sum, item) => sum + Number(item.totalCost || 0), 0);
  const received = paymentsCache.reduce((sum, item) => sum + Number(item.amount || 0), 0);
  return { incoming, cost, received, outstanding: incoming - received, profit: incoming - cost };
}

function summaryCard(label, value, color) {
  return `<div class="summary-card ${color}"><small>${escapeHtml(label)}</small><strong>${escapeHtml(value)}</strong></div>`;
}

async function openSales() {
  await refreshAll();
  renderSales();
  openScreen('salesScreen');
}

function renderSales() {
  const totals = allSalesTotals();
  $('salesSummary').innerHTML = [
    summaryCard('Total Incoming', formatMoney(totals.incoming), 'blue'),
    summaryCard('Total Received', formatMoney(totals.received), 'purple'),
    summaryCard(totals.outstanding < 0 ? 'Advance' : 'Outstanding', formatMoney(Math.abs(totals.outstanding)), totals.outstanding > 0 ? 'red' : 'green'),
    summaryCard('Total Profit', formatMoney(totals.profit), 'green'),
    summaryCard('Buyers', String(buyersCache.length), 'teal'),
    summaryCard('Incoming Parcels', String(parcelsCache.length), 'orange')
  ].join('');
  renderBuyers();
}

function renderBuyers() {
  const query = $('buyerSearch').value.trim().toLowerCase();
  const buyers = buyersCache.filter(buyer =>
    [buyer.name, buyer.mobile, buyer.address].join(' ').toLowerCase().includes(query)
  );

  $('buyerList').innerHTML = buyers.length
    ? buyers.map(buyer => {
        const totals = buyerTotals(buyer.id);
        const dueText = totals.outstanding < 0
          ? 'Advance ' + formatMoney(Math.abs(totals.outstanding))
          : 'Outstanding ' + formatMoney(totals.outstanding);
        return `
          <article class="buyer-card" onclick="openBuyerDetail('${buyer.id}')">
            <div class="owner-icon">🧾</div>
            <div class="buyer-copy">
              <h3>${escapeHtml(buyer.name)}</h3>
              <p>${escapeHtml([buyer.mobile, buyer.address].filter(Boolean).join(' • ') || 'Buyer ledger')}</p>
              <div class="buyer-money">
                <span>Incoming ${formatMoney(totals.incoming)}</span>
                <span>Received ${formatMoney(totals.received)}</span>
                <span class="${totals.outstanding > 0 ? 'due' : ''}">${dueText}</span>
                <span class="profit">Profit ${formatMoney(totals.profit)}</span>
              </div>
            </div>
            <span class="chevron">›</span>
          </article>
        `;
      }).join('')
    : emptyHtml('🧾', buyersCache.length ? 'No matching buyer found.' : 'No buyers yet.', 'Create New Buyer', 'openBuyerForm()');
}

function openBuyerForm(id = null) {
  editingBuyerId = id;
  const buyer = id ? buyersCache.find(item => item.id === id) : null;
  $('buyerForm').reset();
  $('buyerFormTitle').textContent = buyer ? 'Edit Buyer' : 'Create New Buyer';
  $('buyerSaveBtn').textContent = buyer ? 'Save Changes' : 'Save Buyer';

  if (buyer) {
    $('buyerName').value = buyer.name || '';
    $('buyerMobile').value = buyer.mobile || '';
    $('buyerAddress').value = buyer.address || '';
    $('buyerNotes').value = buyer.notes || '';
  }
  openScreen('buyerFormScreen');
}

function backFromBuyerForm() {
  if (editingBuyerId && currentBuyerId === editingBuyerId) openBuyerDetail(currentBuyerId);
  else openSales();
}

async function saveBuyer(event) {
  event.preventDefault();
  const name = $('buyerName').value.trim();
  if (!name) return showToast('Buyer Name is required.');

  const existing = editingBuyerId ? buyersCache.find(item => item.id === editingBuyerId) : null;
  const record = {
    id: existing ? existing.id : makeId('buyer'),
    name,
    mobile: $('buyerMobile').value.trim(),
    address: $('buyerAddress').value.trim(),
    notes: $('buyerNotes').value.trim(),
    createdAt: existing ? existing.createdAt : Date.now(),
    updatedAt: Date.now()
  };

  try {
    await MRDB.put('buyers', record);
    await refreshAll();
    showToast(existing ? 'Buyer updated.' : 'Buyer created.');
    if (existing) openBuyerDetail(record.id);
    else openSales();
  } catch (error) {
    showToast('Could not save buyer.');
  }
}

async function openBuyerDetail(id) {
  if (!id) return openSales();
  await refreshAll();
  const buyer = buyersCache.find(item => item.id === id);
  if (!buyer) return openSales();

  currentBuyerId = id;
  const totals = buyerTotals(id);
  $('buyerDetailName').textContent = buyer.name;
  $('buyerDetailMeta').textContent = [buyer.mobile, buyer.address, buyer.notes].filter(Boolean).join(' • ') || 'Buyer ledger';
  $('buyerSummary').innerHTML = [
    summaryCard('Total Incoming', formatMoney(totals.incoming), 'blue'),
    summaryCard('Total Received', formatMoney(totals.received), 'purple'),
    summaryCard(totals.outstanding < 0 ? 'Advance' : 'Outstanding', formatMoney(Math.abs(totals.outstanding)), totals.outstanding > 0 ? 'red' : 'green'),
    summaryCard('Profit', formatMoney(totals.profit), 'green'),
    summaryCard('Actual Cost', formatMoney(totals.cost), 'orange'),
    summaryCard('Parcels', String(totals.parcels.length), 'teal')
  ].join('');

  renderBuyerHistory(totals);
  openScreen('buyerDetailScreen');
}

function renderBuyerHistory(totals) {
  const entries = [
    ...totals.parcels.map(item => ({ ...item, entryType: 'parcel' })),
    ...totals.payments.map(item => ({ ...item, entryType: 'payment' }))
  ].sort((a, b) => String(b.date).localeCompare(String(a.date)) || b.createdAt - a.createdAt);

  if (!entries.length) {
    $('buyerHistory').innerHTML = emptyHtml('🧾', 'No incoming or received entries yet.');
    return;
  }

  $('buyerHistory').innerHTML = entries.map(entry => {
    if (entry.entryType === 'payment') {
      return `
        <article class="history-card">
          <div class="history-head">
            <div>
              <h3>💜 Received</h3>
              <p>${formatDate(entry.date)} • ${escapeHtml(entry.method || 'Cash')}</p>
            </div>
            <div class="history-amount received">${formatMoney(entry.amount)}</div>
          </div>
          ${entry.note ? `<p class="note-text">${escapeHtml(entry.note)}</p>` : ''}
          <div class="history-actions">
            <button onclick="openPaymentForm('${entry.id}')">Edit</button>
            <button class="danger" onclick="deletePayment('${entry.id}')">Delete</button>
          </div>
        </article>
      `;
    }

    return `
      <article class="history-card">
        <div class="history-head">
          <div>
            <h3>📦 Incoming Parcel</h3>
            <p>${formatDate(entry.date)}</p>
          </div>
          <div class="history-amount">${formatMoney(entry.totalSelling)}</div>
        </div>
        <div class="history-lines">
          ${(entry.lines || []).map(line => `
            <div class="history-line">
              <span>${escapeHtml(line.brandName)} <small>(${escapeHtml(line.drugName)})</small><br>
              <small>${line.packs} packs × ${formatMoney(line.sellingPrice)}</small></span>
              <span>${formatMoney(line.packs * line.sellingPrice)}</span>
            </div>
          `).join('')}
        </div>
        <div class="history-totals">
          <span>Selling ${formatMoney(entry.totalSelling)}</span>
          <span>Actual Cost ${formatMoney(entry.totalCost)}</span>
          <span>Profit ${formatMoney(entry.profit)}</span>
        </div>
        <div class="history-actions">
          <button onclick="openParcelForm('${entry.id}')">Edit</button>
          <button class="danger" onclick="deleteParcel('${entry.id}')">Delete</button>
        </div>
      </article>
    `;
  }).join('');
}

async function deleteCurrentBuyer() {
  const buyer = buyersCache.find(item => item.id === currentBuyerId);
  if (!buyer || !confirm('Delete ' + buyer.name + ' with all incoming and received entries?')) return;

  try {
    const totals = buyerTotals(buyer.id);
    for (const parcel of totals.parcels) await MRDB.delete('parcels', parcel.id);
    for (const payment of totals.payments) await MRDB.delete('payments', payment.id);
    await MRDB.delete('buyers', buyer.id);
    currentBuyerId = null;
    await refreshAll();
    showToast('Buyer deleted.');
    openSales();
  } catch (error) {
    showToast('Could not delete buyer.');
  }
}

/* ADD INCOMING */
function singleBrandMedicines() {
  return mediaCache.filter(item => item.category === 'single');
}

function openParcelForm(id = null) {
  const medicines = singleBrandMedicines();
  if (!medicines.length) {
    showToast('Add a Single Brand Image with prices first.');
    openCategory('single');
    return;
  }

  editingParcelId = id;
  const parcel = id ? parcelsCache.find(item => item.id === id) : null;
  $('parcelForm').reset();
  $('parcelLines').innerHTML = '';
  $('parcelFormTitle').textContent = parcel ? 'Edit Incoming' : 'Add Incoming';
  $('parcelSaveBtn').textContent = parcel ? 'Save Changes' : 'Save Incoming';
  $('parcelDate').value = parcel ? parcel.date : todayValue();

  if (parcel && parcel.lines && parcel.lines.length) {
    parcel.lines.forEach(line => addParcelLine(line));
  } else {
    addParcelLine();
  }

  updateParcelTotals();
  openScreen('parcelFormScreen');
}

function addParcelLine(existingLine = null) {
  const medicines = singleBrandMedicines();
  const wrapper = document.createElement('div');
  wrapper.className = 'parcel-line';
  wrapper.innerHTML = `
    <div class="parcel-line-head">
      <strong>Medicine</strong>
      <button class="remove-line" type="button" onclick="removeParcelLine(this)" aria-label="Remove medicine">×</button>
    </div>
    <label>Select Medicine</label>
    <select class="form-input medicine-select" onchange="updateParcelTotals()">
      <option value="">Select medicine</option>
      ${medicines.map(item => `
        <option value="${item.id}" ${existingLine && existingLine.mediaId === item.id ? 'selected' : ''}>
          ${escapeHtml(item.brandName)} - ${escapeHtml(item.drugName)}
        </option>
      `).join('')}
    </select>
    <div class="line-price">Select medicine to fetch prices.</div>
    <label>Number of Packs</label>
    <input class="form-input packs-input" type="number" min="1" step="1" inputmode="numeric"
      value="${existingLine ? existingLine.packs : ''}" placeholder="Example: 10" oninput="updateParcelTotals()">
  `;
  $('parcelLines').appendChild(wrapper);
  updateParcelTotals();
}

function removeParcelLine(button) {
  const lines = document.querySelectorAll('.parcel-line');
  if (lines.length <= 1) {
    showToast('At least one medicine is required.');
    return;
  }
  button.closest('.parcel-line').remove();
  updateParcelTotals();
}

function collectParcelLines(showErrors = false) {
  const combined = new Map();

  for (const row of document.querySelectorAll('.parcel-line')) {
    const mediaId = row.querySelector('.medicine-select').value;
    const packs = Number(row.querySelector('.packs-input').value);
    const priceBox = row.querySelector('.line-price');
    const medicine = mediaCache.find(item => item.id === mediaId);

    if (!medicine) {
      priceBox.textContent = 'Select medicine to fetch prices.';
      if (showErrors) showToast('Select medicine in every row.');
      continue;
    }

    priceBox.innerHTML = `Selling ${formatMoney(medicine.sellingPrice)} per pack • Actual ${formatMoney(medicine.actualPrice)} per pack`;

    if (!Number.isInteger(packs) || packs <= 0) {
      if (showErrors) showToast('Enter valid packs for ' + medicine.brandName + '.');
      continue;
    }

    if (combined.has(mediaId)) {
      combined.get(mediaId).packs += packs;
    } else {
      combined.set(mediaId, {
        mediaId,
        brandName: medicine.brandName,
        drugName: medicine.drugName,
        packs,
        sellingPrice: Number(medicine.sellingPrice || 0),
        actualPrice: Number(medicine.actualPrice || 0)
      });
    }
  }

  return [...combined.values()];
}

function parcelTotalsFromLines(lines) {
  const totalSelling = lines.reduce((sum, line) => sum + line.packs * line.sellingPrice, 0);
  const totalCost = lines.reduce((sum, line) => sum + line.packs * line.actualPrice, 0);
  return { totalSelling, totalCost, profit: totalSelling - totalCost };
}

function updateParcelTotals() {
  const lines = collectParcelLines(false);
  const totals = parcelTotalsFromLines(lines);
  $('parcelTotals').innerHTML = `
    <div><span>Total Selling</span><strong>${formatMoney(totals.totalSelling)}</strong></div>
    <div><span>Total Actual Cost</span><strong>${formatMoney(totals.totalCost)}</strong></div>
    <div><span>Profit</span><strong>${formatMoney(totals.profit)}</strong></div>
  `;
}

async function saveParcel(event) {
  event.preventDefault();
  if (!currentBuyerId) return showToast('Buyer not selected.');

  const rows = [...document.querySelectorAll('.parcel-line')];
  for (const row of rows) {
    const mediaId = row.querySelector('.medicine-select').value;
    const packs = Number(row.querySelector('.packs-input').value);
    if (!mediaId) return showToast('Select medicine in every row.');
    if (!Number.isInteger(packs) || packs <= 0) return showToast('Enter valid packs in every row.');
  }
  const lines = collectParcelLines(true);
  if (!lines.length) return;

  const totals = parcelTotalsFromLines(lines);
  const existing = editingParcelId ? parcelsCache.find(item => item.id === editingParcelId) : null;
  const record = {
    id: existing ? existing.id : makeId('parcel'),
    buyerId: currentBuyerId,
    date: $('parcelDate').value || todayValue(),
    lines,
    totalSelling: totals.totalSelling,
    totalCost: totals.totalCost,
    profit: totals.profit,
    createdAt: existing ? existing.createdAt : Date.now(),
    updatedAt: Date.now()
  };

  try {
    await MRDB.put('parcels', record);
    await refreshAll();
    showToast(existing ? 'Incoming updated.' : 'Incoming added.');
    openBuyerDetail(currentBuyerId);
  } catch (error) {
    showToast('Could not save incoming.');
  }
}

async function deleteParcel(id) {
  if (!confirm('Delete this incoming parcel?')) return;
  try {
    await MRDB.delete('parcels', id);
    await refreshAll();
    showToast('Incoming deleted.');
    openBuyerDetail(currentBuyerId);
  } catch (error) {
    showToast('Could not delete incoming.');
  }
}

/* ADD RECEIVED */
function openPaymentForm(id = null) {
  editingPaymentId = id;
  const payment = id ? paymentsCache.find(item => item.id === id) : null;
  $('paymentForm').reset();
  $('paymentFormTitle').textContent = payment ? 'Edit Received' : 'Add Received';
  $('paymentSaveBtn').textContent = payment ? 'Save Changes' : 'Save Received';
  $('paymentDate').value = payment ? payment.date : todayValue();

  if (payment) {
    $('paymentAmount').value = payment.amount;
    $('paymentMethod').value = payment.method || 'Cash';
    $('paymentNote').value = payment.note || '';
  }
  openScreen('paymentFormScreen');
}

async function savePayment(event) {
  event.preventDefault();
  if (!currentBuyerId) return showToast('Buyer not selected.');
  const amount = Number($('paymentAmount').value);
  if (!Number.isFinite(amount) || amount <= 0) return showToast('Enter a valid received amount.');

  const existing = editingPaymentId ? paymentsCache.find(item => item.id === editingPaymentId) : null;
  const record = {
    id: existing ? existing.id : makeId('payment'),
    buyerId: currentBuyerId,
    date: $('paymentDate').value || todayValue(),
    amount,
    method: $('paymentMethod').value,
    note: $('paymentNote').value.trim(),
    createdAt: existing ? existing.createdAt : Date.now(),
    updatedAt: Date.now()
  };

  try {
    await MRDB.put('payments', record);
    await refreshAll();
    showToast(existing ? 'Received updated.' : 'Received added.');
    openBuyerDetail(currentBuyerId);
  } catch (error) {
    showToast('Could not save received amount.');
  }
}

async function deletePayment(id) {
  if (!confirm('Delete this received entry?')) return;
  try {
    await MRDB.delete('payments', id);
    await refreshAll();
    showToast('Received entry deleted.');
    openBuyerDetail(currentBuyerId);
  } catch (error) {
    showToast('Could not delete received entry.');
  }
}

/* PRESENTATION VIEWER */
function openViewer(items, title, effect = 'slide') {
  viewerItems = items;
  viewerIndex = 0;
  viewerEffect = EFFECTS[effect] ? effect : 'slide';
  $('viewerTitle').textContent = title || 'Presentation';
  $('viewerScreen').classList.add('open');
  $('viewerScreen').setAttribute('aria-hidden', 'false');
  renderViewer();
}

function renderViewer() {
  const item = viewerItems[viewerIndex];
  if (!item) return closeViewer();

  if (viewerUrl) URL.revokeObjectURL(viewerUrl);
  viewerUrl = item.blob ? URL.createObjectURL(item.blob) : null;

  const effectClass = viewerEffect === 'none' ? '' : 'effect-' + viewerEffect;
  $('viewerStage').innerHTML = (item.fileType || '').startsWith('video/')
    ? `<video class="${effectClass}" src="${viewerUrl}" controls autoplay playsinline></video>`
    : `<img class="${effectClass}" src="${viewerUrl}" alt="">`;

  $('viewerCounter').textContent = (viewerIndex + 1) + ' / ' + viewerItems.length;
  $('viewerCaption').textContent = item.category === 'single'
    ? [item.brandName, item.drugName].filter(Boolean).join(' • ')
    : (item.note || '');
}

function moveViewer(direction) {
  if (!viewerItems.length) return;
  viewerIndex += direction;
  if (viewerIndex < 0) viewerIndex = viewerItems.length - 1;
  if (viewerIndex >= viewerItems.length) viewerIndex = 0;
  renderViewer();
}

function closeViewer() {
  const stage = $('viewerStage');
  const video = stage.querySelector('video');
  if (video) video.pause();
  stage.innerHTML = '';
  if (viewerUrl) URL.revokeObjectURL(viewerUrl);
  viewerUrl = null;
  viewerItems = [];
  $('viewerScreen').classList.remove('open');
  $('viewerScreen').setAttribute('aria-hidden', 'true');
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}

async function toggleViewerFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await $('viewerScreen').requestFullscreen();
  } catch (error) {
    showToast('Fullscreen is not available here.');
  }
}

/* BACKUP AND RESTORE */
function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function dataUrlToBlob(dataUrl) {
  const response = await fetch(dataUrl);
  return response.blob();
}

async function exportBackup() {
  try {
    await refreshAll();
    const media = [];
    for (const item of mediaCache) {
      media.push({
        ...item,
        blob: undefined,
        blobDataUrl: item.blob ? await blobToDataUrl(item.blob) : null
      });
    }

    const backup = {
      app: 'MR Manager',
      version: 1,
      exportedAt: new Date().toISOString(),
      data: {
        media,
        divisions: divisionsCache,
        doctors: doctorsCache,
        buyers: buyersCache,
        parcels: parcelsCache,
        payments: paymentsCache
      }
    };

    const fileName = 'mr-manager-backup-' + todayValue() + '.json';
    const text = JSON.stringify(backup);
    const plugins = window.Capacitor && window.Capacitor.Plugins;

    if (plugins && plugins.Filesystem && plugins.Share) {
      const written = await plugins.Filesystem.writeFile({
        path: fileName,
        data: text,
        directory: 'CACHE',
        encoding: 'utf8'
      });
      await plugins.Share.share({
        title: 'MR Manager Backup',
        text: 'MR Manager offline backup',
        files: [written.uri],
        dialogTitle: 'Save or share backup'
      });
    } else {
      const blob = new Blob([text], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    showToast('Backup prepared.');
  } catch (error) {
    console.error(error);
    showToast('Backup could not be created.');
  }
}

async function importBackup(event) {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;

  try {
    const backup = JSON.parse(await file.text());
    if (!backup || backup.app !== 'MR Manager' || !backup.data) {
      showToast('This is not a valid MR Manager backup.');
      return;
    }
    if (!confirm('Restore this backup? Current app data will be replaced.')) return;

    const media = [];
    for (const item of backup.data.media || []) {
      const { blobDataUrl, ...rest } = item;
      media.push({
        ...rest,
        blob: blobDataUrl ? await dataUrlToBlob(blobDataUrl) : null
      });
    }

    await MRDB.replaceAll({
      media,
      divisions: backup.data.divisions || [],
      doctors: backup.data.doctors || [],
      buyers: backup.data.buyers || [],
      parcels: backup.data.parcels || [],
      payments: backup.data.payments || []
    });

    brandSelection.clear();
    currentBuyerId = null;
    await refreshAll();
    renderCounts();
    openScreen('homeScreen');
    showToast('Backup restored successfully.');
  } catch (error) {
    console.error(error);
    showToast('Backup could not be restored.');
  }
}

/* INIT */
document.addEventListener('DOMContentLoaded', async () => {
  await refreshAll();
  renderCounts();
  renderTabs('brandTabs', brandCategory, 'setBrandCategory');
  renderTabs('manageTabs', manageCategory, 'setManageCategory');

  document.addEventListener('click', event => {
    if (openMenuKey && !event.target.closest('.card-menu') && !event.target.closest('.gear-btn')) {
      openMenuKey = null;
      if ($('divisionScreen').classList.contains('active')) renderDivisions();
      if ($('doctorScreen').classList.contains('active')) renderDoctors();
    }
  });

  $('effectModal').addEventListener('click', event => {
    if (event.target === $('effectModal')) closeEffectPicker();
  });

  const stage = $('viewerStage');
  stage.addEventListener('touchstart', event => {
    touchStartX = event.changedTouches[0].clientX;
  }, { passive: true });

  stage.addEventListener('touchend', event => {
    if (touchStartX === null) return;
    const difference = event.changedTouches[0].clientX - touchStartX;
    touchStartX = null;
    if (Math.abs(difference) < 45) return;
    moveViewer(difference < 0 ? 1 : -1);
  }, { passive: true });

  document.addEventListener('keydown', event => {
    if (!$('viewerScreen').classList.contains('open')) return;
    if (event.key === 'ArrowRight') moveViewer(1);
    if (event.key === 'ArrowLeft') moveViewer(-1);
    if (event.key === 'Escape') closeViewer();
  });
});

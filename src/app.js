import { backend } from './serial.js';
import { flashFirmware, checkImage } from './samba.js';

const DUET3 = { vendorId: 0x1d50, productId: 0x60ee };
const SAMBA = { vendorId: 0x03eb, productId: 0x6124 };
const MAX_SHOWN = 5000;
const $_selector = (selector) => document.querySelector(selector);

let link = null;              // console connection
let reconnect = false;        // reopen the console when the board comes back
let flashing = false;
let partial = '';
const decoder = new TextDecoder();
const lines = [];             // the whole session, for export
const history = [];
let historyAt = 0;

// let rebooted = false

// let flashed = false

let port = false

let active_ = false

let popUpShow = false

let flashButt = false

let rebootButt = false

let blockator = true

// console.log(rebooted)
function showOrHidePopUp(){
  // if(!blockator){
  const bootloader = $_selector(".firmwareBlock .bootloader")
  const bootEvent = (e)=>{
    if(e && !blockator){
      $_selector(".popUp .statusPopUp").textContent = "Are you sure to reboot?"
      rebootButt = true
      popUpShow = true
      checkPopUp(popUpShow)
      active_ = true
      console.log(blockator)
    }
  }
    bootloader.addEventListener('click', bootEvent)
    if(active_){
      active_ = false
      bootloader.removeEventListener('click', bootEvent)
    }
    // }

  const popUpSure = $_selector('.popUpBlockButtons .popUpSure')
  const popUpEvent = async(e)=>{
    if(e){
      active_ = true
      $_selector(".content").style.backgroundColor =  'transparent';
      popUpShow = false
      checkPopUp(popUpShow)
      if(rebootButt){
        rebootToBootloader(true)
      }
      if(flashButt){
        flash(port)
      }
    }
  }
  popUpSure.addEventListener('click', popUpEvent)
  if(active_){
    popUpSure.removeEventListener('click', popUpEvent)
    active_ = false
  }

  const popUpCancel = $_selector('.popUpBlockButtons .popUpCancel')
  const popUpCancelEvent = (e)=>{
    if(e){
      popUpShow = false
      checkPopUp(popUpShow)
      active_ = true
    }
  }
  popUpCancel.addEventListener('click', popUpCancelEvent)
  if(active_){
    popUpCancel.removeEventListener('click', popUpCancelEvent)
    active_ = false
  }
  const flash_ = $_selector(".firmwareBlock .flash")
  const flashEvent = async(e)=>{
    const file = $_selector('.firmwareBlock .custom-file-upload .image')
    if(file.files.length === 0 || file.files[0].type!='application/octet-stream'){
      setStatusError("Error: select .bin first.")
    }else{
      port = await backend.request(SAMBA);
    }
    active_ = true
    if(e && port){
      $_selector(".popUp .statusPopUp").textContent = "Are you sure to flash?"
      popUpShow = true
      checkPopUp(popUpShow)
      flashButt = true
    }
  }

  flash_.addEventListener('click', flashEvent)
  if(active_){
    flash_.removeEventListener('click', flashEvent)
    active_ = false
  }
}

showOrHidePopUp()

function checkPopUp(popUpShow){
  const popUp = $_selector(".popUpBlock")
  if(popUpShow){
      $_selector(".content").style.filter = 'blur(5px)'
      popUp.style.display = 'flex'
      $_selector("body").style.overflowY = 'hidden'
      $_selector("body").style.margin = '0em'
      $_selector(".content").style.backgroundColor =  '#0F0F0F87';
    }else{
      $_selector(".content").style.filter = 'blur(0px)'
      popUp.style.display = 'none'
      $_selector("body").style.margin = '1em'
      $_selector("body").style.overflowY = 'auto'
      $_selector(".content").style.backgroundColor =  'transparent';
    }
}

function setStatus(text, bad = false) {
  $_selector('.header .connectionStatus').textContent = text;
  $_selector('.consoleBlock .error').textContent = ''

  //If all not ok - bad, else: succ
  if(bad){
    $_selector('.header .connectionStatus').classList.remove('successful')
    $_selector('.header .connectionStatus').classList.toggle('bad')
  }else{
    $_selector('.header .connectionStatus').classList.remove('bad')
    $_selector('.header .connectionStatus').classList.toggle('successful')
  }
}

function stamp() {
  const d = new Date();
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
}

function log(text) {
  const line = `${stamp()}  ${text}`;
  lines.push(line);
  const el = $_selector('.consoleInfo .log');
  // const stick = el.scrollTop + el.clientHeight >= el.scrollHeight - 4;
  el.append(line + '\n');
  while (el.childNodes.length > MAX_SHOWN) el.firstChild.remove();
  // if (stick) 
  requestAnimationFrame(()=>{
    el.scrollTop = el.scrollHeight;
  })
  $_selector('.terminalOptions .count').textContent = `${lines.length} lines`;
}

function onBytes(bytes) {
  partial += decoder.decode(bytes, { stream: true });
  let i;
  while ((i = partial.indexOf('\n')) >= 0) {
    const line = partial.slice(0, i).replace(/\r$/, '');
    partial = partial.slice(i + 1);
    if (line !== '') log(line);
  }
}

async function openConsole(port) {
  const opened = await backend.open(port, 115200, onBytes);
  link = opened;
  reconnect = true;
  $_selector('.header .connect').textContent = 'Disconnect';
  setStatus('Connected');
  blockator = false
  setClassStylesForButtons($_selector('.firmwareBlock .bootloader'))
  log('--- connected ---');
  opened.closed.then(() => {
    if (link !== opened) return;
    link = null;
    // After M999 P"ERASE" the bootloader comes up on the same device path, and Firefox would give
    // this object, still carrying the firmware's ids, to the next request.
    opened.close().then(() => {
      if (sended) port.forget();
    });
    log('--- disconnected ---');
    $_selector('.header .connect').textContent = 'Connect';
    blockator = true
    setClassStylesForButtons($_selector('.firmwareBlock .bootloader'))
    setStatus(reconnect ? 'Board disconnected. Waiting for it to come back; press Connect if it does not reconnect by itself.' : 'Not connected', true);
  });
}

// Reopen the console without a click when the browser still holds permission for the board.
async function tryReconnect() {
  if (!reconnect || link || flashing) return;
  const port = await backend.granted(DUET3);
  if (!port) return;
  try {
    await openConsole(port);
  } catch {
    // not ready yet; the next poll retries
  }
}

async function toggleConnection() {
  if (link) {
    reconnect = false;
    await link.close();
    blockator = true
    setClassStylesForButtons($_selector('.firmwareBlock .bootloader'))
    return;
  }
  // console.log(rebooted)
  const port = await backend.request(DUET3, SAMBA);
  if (backend.is(port, SAMBA)) {
    // rebooted = true
    throw new Error('This board is in its ROM bootloader and has no console. Choose the firmware below and press Flash.');
  }else{
    blockator = false
    setClassStylesForButtons($_selector('.firmwareBlock .bootloader'))
  }
  await openConsole(port);
}

async function sendLine(text) {
  if (!link) throw new Error('Not connected');
  log('> ' + text);
  await link.write(new TextEncoder().encode(text + '\n'));
}

function exportLog() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const name = `rrf-console-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.txt`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([lines.join('\n') + '\n'], { type: 'text/plain' }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

async function chosenImage() {
  const file = $_selector('.custom-file-upload .image').files[0];
  if (file === undefined){
    setStatusError('Choose the firmware .bin first')
    return {reboot: false, file:undefined, image: undefined}
  }else{
    setStatusError('')
    const image = new Uint8Array(await file.arrayBuffer());
    checkImage(image, 2 * 1024 * 1024);              // the size is checked against the real chip before erasing
    return {reboot: true, file, image };
  }
}

let sended = false

async function setClassStylesForButtons(button){
  if(blockator){
    button.classList.add('blockButton')
    button.classList.remove('terminalSendButton')
  }else{
    button.classList.remove('blockButton')
    button.classList.add('terminalSendButton')
  }
}

async function rebootToBootloader(bootStart) {
  try{
    if (!link){
      setStatusError('Error: connect to the board first');
    }else{
      let chooseResp = await chosenImage();                             // never open the one-way door without usable firmware in hand
      console.log(chooseResp, 1)
      if(bootStart==true && chooseResp.reboot==true && !sended){
        // if (!confirm('Reboot the board into its ROM bootloader?\n\nIt will not start its firmware again until new firmware has been flashed in step 3.')) return;
        reconnect = false;
        await sendLine('');
        await sendLine('M999 P"ERASE"');
        $_selector('.flash-status').textContent = 'Sent. When the board has re-enumerated as a bootloader, press Flash.';
        $_selector('.flash-status').classList.add('successful')
        rebootButt = false
        sended = true
        blockator = true
        setClassStylesForButtons($_selector('.firmwareBlock .bootloader'))
        return true
      }else{
        return false
      }
    }
  }catch(e){
    setStatusError(e)
    return e
  }
}

async function flash(port) {
  const bar = $_selector('.barBlock .progress');
  bar.hidden = false;
  const boot = await backend.open(port, 921600);
  const note = $_selector('.barBlock .flash-status');
  let flashed = false;
  try {
    const { file, image } = await chosenImage();
    flashing = true;
    $_selector('.firmwareBlock .flash').disabled = true;
    log(`--- flashing ${file.name} (${image.length} bytes) ---`);
    setStatusError('')
    const result = await flashFirmware(boot, image, (stage, done, total) => {
      bar.max = total;
      bar.value = done;
      note.classList.add('successful')
      note.textContent = `${stage}…`;
    }, log);
    note.textContent = `Flashed ${file.name} to ${result.chip} (${result.pages} pages, verified). The board is restarting; power-cycle it if the console does not come back.`;
    log(`--- flashed and verified, ${result.chip} ---`);
    reconnect = true;
    sended = false
    flashed = true;
    blockator = false
  } catch (e) {
    note.classList.remove('successful')
    note.classList.add('bad')
    note.textContent = `Failed: ${e.message}. The board is still in the bootloader; press Flash to try again.`;
    log(`--- flashing failed: ${e.message} ---`);
    setStatusError(e)
  } finally {
    flashing = false;
    flashButt = false
    bar.hidden = true;
    $_selector('.firmwareBlock .flash').disabled = false;
    await boot.close();
    
    // Firefox hands out one port object per device path and keeps the ids it had when first picked,
    // so a port picked as the bootloader would still claim to be one once the firmware is back.
    // Not after a failure: Chrome gives the retry the same object back, and over WebUSB that object
    // can no longer be opened once forgotten.
    if (flashed && backend.is(port, SAMBA)) await port.forget();
  }
}

// Run a UI action, showing any failure in the status line.
function setStatusError(e){
  try{
    const getErrorField = document.querySelector('.consoleBlock .error')
    getErrorField.textContent = e
  }catch(e){
    console.log(`Error: ${e}.`)
  }
}
async function act(fn) {
  try {
    await fn();
  } catch (e) {
    if (e.name === 'NotFoundError') return;        // the port picker was dismissed
    setStatusError(e)
  }
}

if (!backend) {
  $_selector('.unsupported').textContent = window.isSecureContext
    ? 'This browser has neither Web Serial nor WebUSB. Use Chrome, Edge or Opera, or desktop Firefox 151 or newer.'
    : `USB access is blocked because this page was opened over plain HTTP at ${location.host}. Open it at http://localhost or over HTTPS.`;
  $_selector('.unsupported').hidden = false;
  // for (const class_ of ['.header .connectButton', '.firmwareBlock .bootloader', '.firmwareBlock .flash']) $_selector(class_).disabled = true;
} else {
  const backendEvent = () => {act(tryReconnect), active_ = true}
  backend.events.addEventListener('connect', backendEvent);
  setInterval(() => act(tryReconnect), 1000);
  $_selector('.header .connectButton').onclick = () => act(toggleConnection);

  if(blockator){
      $_selector('.firmwareBlock .bootloader').classList.add('blockButton')
      $_selector('.firmwareBlock .bootloader').classList.remove('terminalSendButton')
  }
  
  if(active_){
    backend.events.removeEventListener('connect', backendEvent)
    active_ = false
  }
  // $_selector('.popUpBlockButtons .popUpSure').onClick = () => {console.log(rebooted)}
}

$_selector('.export').onclick = exportLog;
$_selector('.clear').onclick = () => {
  lines.length = 0;
  $_selector('.consoleInfo .log').textContent = '';
  $_selector('.terminalOptions .count').textContent = 'lines 0';
};
const inputEvent = (e)=>{
  e.preventDefault();
  sendInfo()
  active_ = true
}
$_selector('.inputInConsole .terminalSendButton').addEventListener("click", inputEvent)
if(active_){
  $_selector('.inputInConsole .terminalSendButton').removeEventListener("click", inputEvent)
  active_ = false
}
function selectFile(){
  const file = $_selector(".custom-file-upload .image")
  const name = $_selector('.custom-file-upload .btn')
  const fileEvent = () => {
    const fileName = file.files[0]
    if(fileName){
      name.textContent = fileName.name
    }else{
      name.textContent = "Select file..."
    }
  }
  file.addEventListener("change", fileEvent)
  if(active_){
    file.removeEventListener("change", fileEvent)
    active_ = false
  }
}
selectFile()

const keyDownEvent = (e) => {
    if (e.key === 'Enter' && !e.repeat && !popUpShow) {
        const active = document.activeElement;
        const inConsole = active && active.closest('.inputInConsole');
        if (inConsole || active === document.body) {
            e.preventDefault();
            sendInfo();
        }
      active_ = true   
    }
}
document.addEventListener('keydown', keyDownEvent);
if(active_){
  document.removeEventListener('keydown', keyDownEvent)
  active_ = false
}
$_selector('.inputInConsole .terminalInput').onkeydown = (e) => {
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
  e.preventDefault();
  historyAt = Math.max(0, Math.min(history.length, historyAt + (e.key === 'ArrowUp' ? -1 : 1)));
  $_selector('.inputInConsole .terminalInput').value = history[historyAt] ?? '';
};
function sendInfo(){
  const text = $_selector('.inputInConsole .terminalInput').value.trim();
  if (!text) return;
  history.push(text);
  historyAt = history.length;
  $_selector('.inputInConsole .terminalInput').value = '';
  act(() => sendLine(text));
}

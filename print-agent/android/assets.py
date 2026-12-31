"""Run from the repository root with Python Playwright and Edge installed."""
from pathlib import Path
from base64 import b64decode
from playwright.sync_api import sync_playwright
import subprocess

subprocess.run(['node','--input-type=module','-e',"""import {build} from 'vite';
await build({configFile:false,build:{lib:{entry:'features/printing/thermal.ts',formats:['iife'],name:'Thermal',
fileName:()=> 'thermal.js'},outDir:'output/phone',emptyOutDir:false}})"""],check=True)
out=Path('output/phone/assets')
out.mkdir(parents=True,exist_ok=True)
with sync_playwright() as p:
    browser=p.chromium.launch(channel='msedge',headless=True)
    page=browser.new_page()
    page.add_script_tag(path="output/phone/thermal.js")
    for model,fmt,length in [('tsc','retail',5760),('sato','standard',3600)]:
        data=page.evaluate("""format=>Thermal.thermalLabel({product:{sku:'TEST01'},format,quantity:1,showPrice:false}).bits""",fmt)
        pixels=b64decode(data)
        assert len(pixels)==length and any(pixels)
        (out/(model+'.bin')).write_bytes(pixels)
    # The same QR with its darkness level as the visible code.
    for level in (4,5,6):
        data=page.evaluate("""level=>Thermal.thermalLabel({product:{sku:'TEST01'},format:'retail',quantity:1,showPrice:false,
            labelOverrides:{displaySku:'D'+level}}).bits""",level)
        pixels=b64decode(data)
        assert len(pixels)==5760
        (out/f'tsc-d{level}.bin').write_bytes(pixels)
    # The old roll is only checked by tests/Packets.java; it is not part of the app.
    data=page.evaluate("""()=>Thermal.thermalLabel({product:{sku:'TEST01'},format:'retail',quantity:1,showPrice:false},undefined,1).bits""")
    (out.parent/'tsc-roll1.bin').write_bytes(b64decode(data))
    browser.close()

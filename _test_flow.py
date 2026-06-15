"""Autonomous test driver for flow_automation.py.
Creates a tiny job, runs worker in TEST MODE, reports result + screenshots."""
import os, json, time, shutil, subprocess, sys

ROOT = os.path.dirname(os.path.abspath(__file__))
TEST_PROD = os.path.join(ROOT, 'flow_jobs', 'c5071edc61ad', 'products', 'product_001.png')
TEST_LIST = os.path.join(ROOT, 'flow_jobs', 'c5071edc61ad', 'listings', 'listing_001.jpg')

if not os.path.exists(TEST_PROD) or not os.path.exists(TEST_LIST):
    print('Missing test images')
    sys.exit(1)

job_id = 'autotest_' + str(int(time.time()))
job_dir = os.path.join(ROOT, 'flow_jobs', job_id)
os.makedirs(os.path.join(job_dir, 'products'), exist_ok=True)
os.makedirs(os.path.join(job_dir, 'listings'), exist_ok=True)
shutil.copy(TEST_PROD, os.path.join(job_dir, 'products', 'product_001.png'))
shutil.copy(TEST_LIST, os.path.join(job_dir, 'listings', 'listing_001.jpg'))

prompt = 'Replace product in image 1 with product in image 2'
job = {
    'id': job_id,
    'products': [{'index': 0, 'name': 'product.png', 'file': 'products/product_001.png', 'basename': 'product_001.png'}],
    'listings': [{'index': 0, 'name': 'listing.jpg', 'file': 'listings/listing_001.jpg', 'basename': 'listing_001.jpg'}],
    'prompt': prompt, 'pair_count': 1,
}
with open(os.path.join(job_dir, 'job.json'), 'w', encoding='utf-8') as f:
    json.dump(job, f, ensure_ascii=False, indent=2)
with open(os.path.join(job_dir, 'prompt.txt'), 'w', encoding='utf-8') as f:
    f.write(prompt)

print(f'Job dir: {job_dir}')
env = os.environ.copy()
env['FLOW_AUTO_TEST'] = '1'
env['PYTHONIOENCODING'] = 'utf-8'

start = time.time()
proc = subprocess.Popen(
    [sys.executable, os.path.join(ROOT, 'flow_automation.py'), job_id, job_dir],
    stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env, text=True, encoding='utf-8',
)

stdout_lines = []
result_path = os.path.join(job_dir, 'result.json')
TIMEOUT = 240
while time.time() - start < TIMEOUT:
    if proc.poll() is not None:
        break
    time.sleep(2)
    # Try to read stdout buffered lines (non-blocking is tricky in Python; use poll-end)
if proc.poll() is None:
    proc.terminate()
    try: proc.wait(timeout=15)
    except Exception:
        proc.kill()
out, err = proc.communicate(timeout=5) if proc.stdout else ('', '')
elapsed = time.time() - start

print(f'\n=== Worker exited in {elapsed:.1f}s ===')
print('STDOUT events (all):')
for ln in (out or '').splitlines():
    print('  ' + ln)
if err:
    print('STDERR:')
    for ln in (err or '').splitlines()[-15:]:
        print('  ' + ln)
if os.path.exists(result_path):
    print('\n=== result.json ===')
    with open(result_path, encoding='utf-8') as f:
        print(f.read())
else:
    print('\n!!! result.json not written')

# List screenshots
screenshots = sorted([f for f in os.listdir(job_dir) if f.startswith('screenshot_')])
print(f'\nScreenshots ({len(screenshots)}):')
for s in screenshots:
    sp = os.path.join(job_dir, s)
    sz = os.path.getsize(sp)
    print(f'  {s} ({sz//1024} KB)')
print(f'\nJob dir: {job_dir}')

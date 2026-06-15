#!/usr/bin/env python
"""Helper to open Edge with one of the 3 Flow profiles so user can login.
Usage:
    py flow_profile_login.py 1    # opens seller-1 profile
    py flow_profile_login.py 2    # opens seller-2 profile
    py flow_profile_login.py 3    # opens seller-3 profile

After Edge opens: login Google account → visit labs.google/flow → close Edge.
Cookies persist in the profile directory; automation script reuses them.
"""
import sys, os, subprocess

EDGE = r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
PROFILES_ROOT = r'C:\flow-profiles'

def main():
    if len(sys.argv) < 2 or sys.argv[1] not in ('1', '2', '3'):
        print('Usage: py flow_profile_login.py <1|2|3>')
        sys.exit(1)
    n = sys.argv[1]
    profile_dir = os.path.join(PROFILES_ROOT, f'seller-{n}')
    if not os.path.exists(profile_dir):
        print(f'Profile directory not found: {profile_dir}')
        sys.exit(1)
    if not os.path.exists(EDGE):
        print(f'Edge not found at: {EDGE}')
        sys.exit(1)

    print(f'Opening Edge with profile: {profile_dir}')
    print('-> Login Google account → visit labs.google/flow → close window when done.')
    subprocess.Popen([
        EDGE,
        f'--user-data-dir={profile_dir}',
        'https://labs.google/flow',
    ])

if __name__ == '__main__':
    main()

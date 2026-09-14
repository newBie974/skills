#!/usr/bin/env python3
"""Send a scaffold to an image model and get a polished render back.

The scaffold already carries the real text, laid out deterministically by
compose.py. The prompt's job is to preserve it and improve everything else —
never to write copy, because image models mangle typography.

Usage:
  polish.py --prompt-file prompt.txt --image scaffold.png [--image ref.jpg ...] --output out.jpg

Needs GEMINI_API_KEY in the environment.
"""
import argparse
import base64
import json
import os
import subprocess
import sys
import tempfile

MODEL = 'gemini-3-pro-image'
URL = f'https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent'


def api_key():
    key = os.environ.get('GEMINI_API_KEY', '').strip()
    if not key:
        sys.exit('GEMINI_API_KEY is not set')
    return key


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--prompt-file', required=True)
    p.add_argument('--image', action='append', default=[])
    p.add_argument('--output', required=True)
    p.add_argument('--aspect', default='9:16')
    a = p.parse_args()

    parts = [{'text': open(a.prompt_file, encoding='utf-8').read()}]
    for path in a.image:
        mime = 'image/png' if path.endswith('.png') else 'image/jpeg'
        with open(path, 'rb') as f:
            parts.append({'inline_data': {'mime_type': mime,
                                          'data': base64.b64encode(f.read()).decode()}})

    body = {
        'contents': [{'parts': parts}],
        'generationConfig': {
            'responseModalities': ['IMAGE'],
            'imageConfig': {'aspectRatio': a.aspect, 'imageSize': '4K'},
        },
    }
    with tempfile.NamedTemporaryFile('w', suffix='.json', delete=False) as tf:
        json.dump(body, tf)
        body_path = tf.name
    out = subprocess.run(
        ['curl', '-sS', '--max-time', '600', URL,
         '-H', 'Content-Type: application/json', '-H', f'x-goog-api-key: {api_key()}',
         '--data-binary', f'@{body_path}'],
        capture_output=True, text=True)
    os.unlink(body_path)
    if out.returncode != 0:
        sys.exit(f'curl failed: {out.stderr}')
    resp = json.loads(out.stdout)
    if 'error' in resp:
        sys.exit(f'API error: {json.dumps(resp["error"])[:400]}')

    for part in resp['candidates'][0]['content'].get('parts', []):
        data = part.get('inlineData') or part.get('inline_data')
        if data:
            with open(a.output, 'wb') as f:
                f.write(base64.b64decode(data['data']))
            print(f'image -> {a.output}')
            return
    sys.exit(f'no image in response: {json.dumps(resp)[:500]}')


if __name__ == '__main__':
    main()

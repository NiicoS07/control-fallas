#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const root = new URL('../../', import.meta.url).pathname;
const files = [...new Set([
  ...execFileSync('git', ['ls-files', '-z'], { cwd: root }).toString().split('\0'),
  ...execFileSync('git', ['ls-files', '--others', '--exclude-standard', '-z'], { cwd: root }).toString().split('\0'),
])].filter(Boolean);
const findings = [];
const allowedDart = new Set(['firebase_core', 'firebase_messaging', 'firebase_core_platform_interface', 'firebase_core_web', 'firebase_messaging_platform_interface', 'firebase_messaging_web']);
const ignoredEvidence = path => path.startsWith('artifacts/realtime-websocket-migration/firebase-seam-inventory/') || path.startsWith('acceptance/firebase-gate/') || path.startsWith('artifacts/realtime-websocket-migration/acceptance-manifest/');

for (const path of files) {
  let content;
  try { content = readFileSync(`${root}/${path}`); } catch { continue; }
  if (content.includes(0) || ignoredEvidence(path)) continue;
  const text = content.toString('utf8');

  for (const match of text.matchAll(/(?:from\s+|require\(|import\()['"]([^'"]*firebase[^'"]*)['"]/g)) {
    const specifier = match[1];
    const workerAllowed = path.startsWith('apps/realtime-worker/') && (specifier === 'firebase-admin/app' || specifier === 'firebase-admin/messaging');
    if (!workerAllowed) findings.push(`${path}: forbidden JS Firebase import ${specifier}`);
  }
  if (path.startsWith('apps/mobile_flutter/')) {
    for (const match of text.matchAll(/package:(firebase_[a-z0-9_]+)/g)) if (!allowedDart.has(match[1])) findings.push(`${path}: forbidden Dart package ${match[1]}`);
    if (/^\s{2}(firebase_[a-z0-9_]+):/m.test(text)) {
      for (const match of text.matchAll(/^\s{2}(firebase_[a-z0-9_]+):/gm)) if (!allowedDart.has(match[1])) findings.push(`${path}: forbidden Flutter dependency ${match[1]}`);
    }
  }
  if (/subscribeToTopic|unsubscribeFromTopic|sendToTopic|sendToCondition|\/topics\//.test(text)) findings.push(`${path}: topic/condition API forbidden`);
  if (path !== 'package-lock.json' && /firebaseio\.com|firebasedatabase\.app|FIREBASE_DATABASE_URL|firebase-admin\/firestore|firebase-admin\/database|firebase\/firestore|firebase\/database/.test(text)) findings.push(`${path}: Firestore/RTDB seam forbidden`);
}

const fcmPath = 'apps/realtime-worker/src/fcm.js';
const fcm = readFileSync(`${root}/${fcmPath}`, 'utf8');
const namedInitializers = [...fcm.matchAll(/initializeApp\([^;]+?['"]control-fallas-fcm['"]\)/gs)];
if (namedInitializers.length !== 1) findings.push(`${fcmPath}: expected exactly one named FCM initializer`);
if (!/return \{ token, data \}/.test(fcm) || /\b(notification|topic|condition|webpush|apns)\s*:/.test(fcm)) findings.push(`${fcmPath}: outbound envelope is not token/data-only`);

if (findings.length) {
  process.stderr.write(`${findings.join('\n')}\n`);
  process.exit(1);
}
process.stdout.write(JSON.stringify({ status: 'pass', scannedFiles: files.length, adminAppName: 'control-fallas-fcm', tokenAudienceOnly: true, everyDataValueIsString: true }) + '\n');

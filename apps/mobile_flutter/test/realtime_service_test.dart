import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/services/realtime_service.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';

import 'fake_shared_preferences_async.dart';

Map<String, dynamic> frame(String id, int version) => {
  'schemaVersion': 1,
  'eventId': id,
  'type': 'TicketChanged',
  'aggregate': {'type': 'ticket', 'id': '42', 'version': version},
  'changeKinds': ['status'],
  'queryKeys': ['tenant:t1:tickets:list', 'tenant:t1:ticket:42'],
  'occurredAt': '2026-08-26T12:00:00Z',
};

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    SharedPreferencesAsyncPlatform.instance = FakeSharedPreferencesAsync();
    RealtimeService.instance.unregisterInvalidator('test');
  });

  test('Socket and FCM with the same eventId invalidate once', () async {
    var invalidations = 0;
    RealtimeService.instance.registerInvalidator('test', (
      keys,
      dirtyAll,
    ) async {
      invalidations++;
      expect(keys, contains('tenant:t1:tickets:list'));
    });

    expect(
      await RealtimeService.instance.ingestEvent(
        frame('event-1', 1),
        source: 'socket',
      ),
      isTrue,
    );
    expect(
      await RealtimeService.instance.ingestEvent(
        frame('event-1', 1),
        source: 'fcm',
      ),
      isFalse,
    );
    expect(invalidations, 1);
  });

  test('aggregate version gap triggers dirtyAll resync', () async {
    var normal = 0;
    var dirtyAll = 0;
    RealtimeService.instance.registerInvalidator('test', (keys, dirty) async {
      dirty ? dirtyAll++ : normal++;
    });

    await RealtimeService.instance.ingestEvent(
      frame('event-1', 1),
      source: 'socket',
    );
    await RealtimeService.instance.ingestEvent(
      frame('event-3', 3),
      source: 'socket',
    );
    expect(normal, 2);
    expect(dirtyAll, 1);
  });

  test('event arriving during recovery is not stranded in RECEIVED', () async {
    final firstInvalidationStarted = Completer<void>();
    final releaseFirstInvalidation = Completer<void>();
    var invalidations = 0;
    RealtimeService.instance.registerInvalidator('test', (keys, dirty) async {
      invalidations++;
      if (invalidations == 1) {
        firstInvalidationStarted.complete();
        await releaseFirstInvalidation.future;
      }
    });

    final first = RealtimeService.instance.ingestEvent(
      frame('event-1', 1),
      source: 'socket',
    );
    await firstInvalidationStarted.future;
    final second = RealtimeService.instance.ingestEvent(
      frame('event-2', 2),
      source: 'socket',
    );
    releaseFirstInvalidation.complete();
    await Future.wait([first, second]);

    expect(invalidations, 2);
    expect(
      await RealtimeService.instance.ingestEvent(
        frame('event-2', 2),
        source: 'fcm',
      ),
      isFalse,
    );
  });

  test(
    'decodeEventFrame reads the Uint8List the worker actually emits for domain.event',
    () {
      final bytes = Uint8List.fromList(utf8.encode(jsonEncode(frame('event-9', 1))));
      final decoded = RealtimeService.decodeEventFrame(bytes);
      expect(decoded, isNotNull);
      expect(decoded!['eventId'], 'event-9');
      expect(decoded['queryKeys'], contains('tenant:t1:tickets:list'));
    },
  );

  test('decodeEventFrame also reads a ByteBuffer and a List<int>', () {
    final bytes = Uint8List.fromList(utf8.encode(jsonEncode(frame('event-10', 1))));
    expect(RealtimeService.decodeEventFrame(bytes.buffer)!['eventId'], 'event-10');
    expect(
      RealtimeService.decodeEventFrame(bytes.toList())!['eventId'],
      'event-10',
    );
  });

  test('decodeEventFrame still accepts a plain Map (non-binary transports)', () {
    final decoded = RealtimeService.decodeEventFrame(frame('event-11', 1));
    expect(decoded!['eventId'], 'event-11');
  });

  test('decodeEventFrame rejects garbage without throwing', () {
    expect(RealtimeService.decodeEventFrame('not json'), isNull);
    expect(RealtimeService.decodeEventFrame(42), isNull);
    expect(RealtimeService.decodeEventFrame(null), isNull);
  });

  test('invalidatesTicket reconoce el detalle del ticket y el scope, y nada más', () {
    expect(RealtimeService.invalidatesTicket(['tenant:t1:tickets:detail:42'], 42), isTrue);
    expect(RealtimeService.invalidatesTicket(['tenant:t1:ticket:42'], '42'), isTrue);
    expect(RealtimeService.invalidatesTicket(['tenant:t1:tickets:detail:421'], 42), isFalse);
    expect(RealtimeService.invalidatesTicket(['tenant:t1:tickets:list'], 42), isFalse);
    expect(RealtimeService.invalidatesTicket(const [], 42), isFalse);
  });
}

import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/services/api_service.dart';

void main() {
  test('FCM accepts only the exact installation and generation', () {
    const installationId = '11111111-1111-4111-8111-111111111111';
    expect(
      isExpectedPushAudience(
        {'installationId': installationId, 'generation': '7'},
        installationId: installationId,
        generation: 7,
      ),
      isTrue,
    );
    expect(
      isExpectedPushAudience(
        {'installationId': installationId, 'generation': '6'},
        installationId: installationId,
        generation: 7,
      ),
      isFalse,
    );
    expect(
      isExpectedPushAudience(
        {'installationId': 'other', 'generation': '7'},
        installationId: installationId,
        generation: 7,
      ),
      isFalse,
    );
  });
}

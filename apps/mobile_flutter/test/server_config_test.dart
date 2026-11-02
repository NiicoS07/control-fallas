import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/services/server_config.dart';

void main() {
  test('acepta https público, http en LAN/localhost y normaliza', () {
    expect(ServerConfig.validate('https://control-fallas.dev/').url, 'https://control-fallas.dev');
    expect(ServerConfig.validate('http://192.168.1.50:3000').url, 'http://192.168.1.50:3000');
    expect(ServerConfig.validate('http://localhost:3000').url, 'http://localhost:3000');
    expect(ServerConfig.validate('http://10.0.2.2:3000').url, 'http://10.0.2.2:3000');
    expect(ServerConfig.validate('http://172.20.0.5').url, 'http://172.20.0.5');
  });

  test('rechaza lo inseguro o mal formado', () {
    for (final bad in [
      '',
      'control-fallas.dev',
      'javascript:alert(1)',
      'file:///etc/passwd',
      'ftp://x.cl',
      'http://control-fallas.dev',
      'http://8.8.8.8:3000',
      'http://172.32.0.1',
      'https://user:pass@control-fallas.dev',
      'https://control-fallas.dev/api',
      'https://control-fallas.dev/#x',
      'https://control-fallas.dev?x=1',
    ]) {
      expect(ServerConfig.validate(bad).ok, false, reason: bad);
    }
  });
}

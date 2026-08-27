import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'package:shared_preferences_platform_interface/types.dart';

base class FakeSharedPreferencesAsync extends SharedPreferencesAsyncPlatform {
  final Map<String, Object> values = {};

  Set<String> _keys(GetPreferencesParameters parameters) {
    final allow = parameters.filter.allowList;
    return values.keys
        .where((key) => allow == null || allow.contains(key))
        .toSet();
  }

  @override
  Future<void> setString(
    String key,
    String value,
    SharedPreferencesOptions options,
  ) async => values[key] = value;
  @override
  Future<void> setBool(
    String key,
    bool value,
    SharedPreferencesOptions options,
  ) async => values[key] = value;
  @override
  Future<void> setDouble(
    String key,
    double value,
    SharedPreferencesOptions options,
  ) async => values[key] = value;
  @override
  Future<void> setInt(
    String key,
    int value,
    SharedPreferencesOptions options,
  ) async => values[key] = value;
  @override
  Future<void> setStringList(
    String key,
    List<String> value,
    SharedPreferencesOptions options,
  ) async => values[key] = value;
  @override
  Future<String?> getString(
    String key,
    SharedPreferencesOptions options,
  ) async => values[key] as String?;
  @override
  Future<bool?> getBool(String key, SharedPreferencesOptions options) async =>
      values[key] as bool?;
  @override
  Future<double?> getDouble(
    String key,
    SharedPreferencesOptions options,
  ) async => values[key] as double?;
  @override
  Future<int?> getInt(String key, SharedPreferencesOptions options) async =>
      values[key] as int?;
  @override
  Future<List<String>?> getStringList(
    String key,
    SharedPreferencesOptions options,
  ) async => values[key] as List<String>?;
  @override
  Future<Set<String>> getKeys(
    GetPreferencesParameters parameters,
    SharedPreferencesOptions options,
  ) async => _keys(parameters);
  @override
  Future<Map<String, Object>> getPreferences(
    GetPreferencesParameters parameters,
    SharedPreferencesOptions options,
  ) async => {for (final key in _keys(parameters)) key: values[key]!};
  @override
  Future<void> clear(
    ClearPreferencesParameters parameters,
    SharedPreferencesOptions options,
  ) async {
    final allow = parameters.filter.allowList;
    if (allow == null) {
      values.clear();
    } else {
      values.removeWhere((key, _) => allow.contains(key));
    }
  }
}

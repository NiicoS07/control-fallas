class User {
  final int id;
  final String email;
  final String nombre;
  final String apellido;
  final String rol;

  User({
    required this.id,
    required this.email,
    required this.nombre,
    required this.apellido,
    required this.rol,
  });

  factory User.fromJson(Map<String, dynamic> json) {
    return User(
      id: json['id'],
      email: json['email'],
      nombre: json['nombre'],
      apellido: json['apellido'],
      rol: json['rol'],
    );
  }

  String get fullName => '$nombre $apellido';
}

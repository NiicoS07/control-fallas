class User {
  final String id; // Cambiado de int a String para soportar IDs de Prisma (cuid)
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
    // El backend puede devolver: {id, email, name, rol}
    // Necesitamos extraer nombre y apellido de 'name' si no vienen separados
    String nombreCompleto = json['name'] ?? '';
    List<String> partesNombre = nombreCompleto.split(' ');

    return User(
      id: json['id'].toString(), // Asegurar que siempre sea String
      email: json['email'] ?? '',
      nombre: json['nombre'] ?? (partesNombre.isNotEmpty ? partesNombre.first : 'Usuario'),
      apellido: json['apellido'] ?? (partesNombre.length > 1 ? partesNombre.skip(1).join(' ') : ''),
      rol: json['rol'] ?? 'TECNICO',
    );
  }

  String get fullName => '$nombre $apellido';
}

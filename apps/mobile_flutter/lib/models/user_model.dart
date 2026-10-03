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
    String nombreCompleto = (json['name'] ?? '').toString().trim();
    List<String> partesNombre = nombreCompleto.isEmpty ? [] : nombreCompleto.split(RegExp(r'\s+'));
    final nombre = (json['nombre'] ?? '').toString().trim();

    return User(
      id: json['id'].toString(), // Asegurar que siempre sea String
      email: json['email'] ?? '',
      // Nunca vacío: la UI usa nombre[0] para el avatar.
      nombre: nombre.isNotEmpty ? nombre : (partesNombre.isNotEmpty ? partesNombre.first : 'Usuario'),
      apellido: json['apellido'] ?? (partesNombre.length > 1 ? partesNombre.skip(1).join(' ') : ''),
      rol: json['rol'] ?? json['role'] ?? 'TECNICO',
    );
  }

  String get fullName => '$nombre $apellido';
}

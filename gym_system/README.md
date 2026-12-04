# GymSystem – Sistema de Gestión de Gimnasios

Sistema integral de gestión de gimnasios desarrollado con **Python, Flask y SQLAlchemy**, diseñado para centralizar la administración de clientes, operaciones y procesos internos de un gimnasio.

## Descripción

GymSystem es una aplicación web que permite gestionar diferentes áreas de un gimnasio mediante una estructura modular, separación de responsabilidades y control de acceso según los roles de usuario.

## Tecnologías

- **Backend:** Python, Flask.
- **ORM:** SQLAlchemy.
- **Frontend:** HTML, CSS, JavaScript y Jinja2.
- **Base de datos:** configuración mediante variables de entorno.
- **Pruebas:** Pytest.
- **Despliegue:** configuración para Render.

## Funcionalidades y roles

| Rol | Permisos principales |
|---|---|
| Administrador | Acceso total al sistema |
| Recepcionista | Gestión de clientes, pagos y ventas |
| Entrenador | Consulta de clientes y asistencia |

## Arquitectura del proyecto

```text
gym_system/
├── controllers/
├── database/
├── docs/
├── music/
├── routes/
├── scripts/
├── services/
├── static/
├── templates/
├── tests/
├── tools/
├── utils/
├── .env.example
├── app.py
├── config.py
├── migrate.py
├── requirements.txt
└── seed.py
```

La aplicación utiliza una organización modular para separar rutas, controladores, servicios, acceso a datos y recursos de la interfaz.

## Instalación y ejecución

**1. Clonar el repositorio**

```bash
git clone https://github.com/Jnajera-10/gymsystem.git
cd gymsystem/gym_system
```

**2. Crear un entorno virtual**

```bash
python -m venv venv
```

**3. Activar el entorno virtual**

Windows:

```bash
venv\Scripts\activate
```

Linux / macOS:

```bash
source venv/bin/activate
```

**4. Instalar dependencias**

```bash
pip install -r requirements.txt
```

**5. Configurar variables de entorno**

```bash
cp .env.example .env
```

En Windows también puedes copiar el archivo manualmente. Completa las variables necesarias en `.env` antes de iniciar la aplicación.

**6. Ejecutar el sistema**

```bash
python app.py
```

## Configuración regional

El sistema utiliza la zona horaria:

`America/Bogota (UTC-5)`

## Pruebas

Para ejecutar las pruebas automatizadas:

```bash
pytest tests/
```

## Despliegue

El proyecto incluye archivos de configuración para su despliegue en Render. Consulta `DEPLOY.md` para conocer el procedimiento de publicación.

## Seguridad

- Las credenciales se administran mediante variables de entorno.
- El archivo `.env` no debe publicarse.
- Se proporciona `.env.example` como referencia de configuración.

## Autor

**José Nájera**

Junior Software Developer |

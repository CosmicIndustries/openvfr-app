#include <QGuiApplication>
#include <QQmlApplicationEngine>
#include <QQuickWindow>
#include <QSGRendererInterface>
#include <QUrl>
#include <QtGlobal>

int main(int argc, char *argv[])
{
    // MapLibre Native Qt 3.x QML integration currently renders through OpenGL.
    // Select the Qt Quick OpenGL RHI before creating the application/window.
    QQuickWindow::setGraphicsApi(QSGRendererInterface::OpenGLRhi);

    QGuiApplication app(argc, argv);
    QGuiApplication::setApplicationName(QStringLiteral("OpenVFR"));
    QGuiApplication::setOrganizationName(QStringLiteral("CosmicIndustries"));

    QQmlApplicationEngine engine;

    const QString styleUrl = qEnvironmentVariable(
        "OPENVFR_MAP_STYLE_URL",
        QStringLiteral("https://demotiles.maplibre.org/style.json")
    );
    engine.rootContext()->setContextProperty(
        QStringLiteral("openVfrMapStyleUrl"), styleUrl
    );

    QObject::connect(
        &engine,
        &QQmlApplicationEngine::objectCreationFailed,
        &app,
        []() { QCoreApplication::exit(EXIT_FAILURE); },
        Qt::QueuedConnection
    );

    engine.loadFromModule(QStringLiteral("Cosmic.OpenVFR"), QStringLiteral("Main"));
    return app.exec();
}

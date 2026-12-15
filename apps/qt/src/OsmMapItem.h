#pragma once

#include <QCache>
#include <QDateTime>
#include <QImage>
#include <QHash>
#include <QNetworkAccessManager>
#include <QMutex>
#include <QQuickPaintedItem>
#include <QSet>
#include <QString>
#include <QtQml/qqmlregistration.h>

class QNetworkDiskCache;
class QPainter;

// Qt's generated QQmlElement wrapper derives from registered QML types.
class OsmMapItem : public QQuickPaintedItem
{
    Q_OBJECT
    QML_NAMED_ELEMENT(OsmMap)
    Q_PROPERTY(double centerLatitude READ centerLatitude WRITE setCenterLatitude NOTIFY viewChanged)
    Q_PROPERTY(double centerLongitude READ centerLongitude WRITE setCenterLongitude NOTIFY viewChanged)
    Q_PROPERTY(double zoomLevel READ zoomLevel WRITE setZoomLevel NOTIFY viewChanged)
    Q_PROPERTY(bool mapReady READ mapReady NOTIFY statusChanged)
    Q_PROPERTY(QString errorString READ errorString NOTIFY statusChanged)

public:
    explicit OsmMapItem(QQuickItem *parent = nullptr);

    double centerLatitude() const noexcept { return m_centerLatitude; }
    double centerLongitude() const noexcept { return m_centerLongitude; }
    double zoomLevel() const noexcept { return m_zoomLevel; }
    bool mapReady() const noexcept { return m_mapReady; }
    QString errorString() const { return m_errorString; }

    void setCenterLatitude(double latitude);
    void setCenterLongitude(double longitude);
    void setZoomLevel(double zoom);

    void paint(QPainter *painter) override;

    Q_INVOKABLE void pan(double dx, double dy);
    Q_INVOKABLE void zoomBy(double delta);

signals:
    void viewChanged();
    void statusChanged();

private:
    void scheduleTileRequest(const QString &key, int zoom, int x, int y);
    void requestTile(const QString &key, int zoom, int x, int y);
    void setErrorString(const QString &message);
    void updateCenterFromWorldPixels(double x, double y, double worldSize);

    QNetworkAccessManager m_network;
    QNetworkDiskCache *m_diskCache = nullptr;
    struct CachedTile {
        QImage image;
        QDateTime expiresAt;
    };

    QCache<QString, CachedTile> m_tiles;
    QSet<QString> m_inFlight;
    QMutex m_scheduledMutex;
    QSet<QString> m_scheduled;
    QHash<QString, qint64> m_failedUntil;

    double m_centerLatitude = 31.15;
    double m_centerLongitude = -81.49;
    double m_zoomLevel = 9.0;
    bool m_mapReady = false;
    QString m_errorString;
};

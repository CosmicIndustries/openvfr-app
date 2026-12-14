#pragma once

#include <QObject>
#include <QJsonObject>
#include <QNetworkAccessManager>
#include <QPointer>
#include <QTimer>
#include <QStringList>

class QNetworkReply;

/**
 * Native implementation of packages/shared/src/tileManifest.ts.
 *
 * Keeps the tile-host manifest scoped to its base URL, validates the SHA-256
 * entries, persists the last good copy atomically, and adds the same
 * ?v=<first-12-hex> cache key used by the web and React Native clients.
 *
 * The access key is a public client identifier, not a secret. It is added
 * only to static tile-file URLs, never to manifest.json or the API.
 */
class TileManifestClient final : public QObject
{
    Q_OBJECT
    Q_PROPERTY(QString tilesBaseUrl READ tilesBaseUrl WRITE setTilesBaseUrl NOTIFY tilesBaseUrlChanged)
    Q_PROPERTY(bool ready READ isReady NOTIFY readyChanged)
    Q_PROPERTY(QString lastError READ lastError NOTIFY lastErrorChanged)

public:
    explicit TileManifestClient(QObject *parent = nullptr);

    QString tilesBaseUrl() const;
    void setTilesBaseUrl(const QString &baseUrl);

    bool isReady() const;
    QString lastError() const;

    void setTileKey(const QString &key);

    Q_INVOKABLE void load();
    Q_INVOKABLE void refresh();
    Q_INVOKABLE QString tileUrl(const QString &fileName) const;
    Q_INVOKABLE QString pmtilesUrl(const QString &fileName) const;
    Q_INVOKABLE QString archiveFileName(const QString &country, const QString &kind) const;
    Q_INVOKABLE QString datasetFileName(const QString &country, const QString &kind) const;

    static bool isValidSha256(const QString &value);
    static QString archiveName(const QString &country, const QString &kind,
                               const QJsonObject &files);
    static QString datasetName(const QString &country, const QString &kind);

signals:
    void tilesBaseUrlChanged();
    void readyChanged();
    void lastErrorChanged();
    // initialVersioningOnly is true when the first manifest arrives after a
    // caller already emitted an unversioned URL; it is not a dataset update.
    void manifestChanged(const QStringList &changedFiles, bool initialVersioningOnly);

private:
    bool adoptManifest(const QByteArray &json, bool fromNetwork, QString *error);
    bool loadStoredManifest();
    void persistManifest() const;
    void fetchManifest();
    void setReady(bool ready);
    void setLastError(const QString &error);
    QString manifestPath() const;

    QNetworkAccessManager m_network;
    QPointer<QNetworkReply> m_reply;
    QTimer m_requestTimeout;
    QTimer m_pollTimer;

    QString m_tilesBaseUrl;
    QString m_tileKey;
    QString m_lastError;
    QJsonObject m_manifest;
    QJsonObject m_files;
    bool m_hasManifest = false;
    bool m_ready = false;
    bool m_loading = false;
    bool m_unversionedUrlIssued = false;
};

import fs from 'fs';
import path from 'path';
import SftpClient from 'ssh2-sftp-client';
import { ProcessingStrategy, OutputMetadata } from './ProcessingStrategy';
import { getCsvInfoFast, getFileSize } from '../utils/fileUtils';

interface SftpConfig {
    host: string;
    port: number;
    username: string;
    password: string;
    remoteDir: string;
}

const FALLBACK_SFTP_CONFIG: SftpConfig = {
    host: 'secureftp.scotiabank.com.pe',
    port: 22,
    username: 'usftp665',
    password: 'K5Y3do7E',
    remoteDir: '/IN/02PegadoOfertas'
};

function extractStringVar(scriptContent: string, varName: string): string | undefined {
    const regex = new RegExp(`^\\s*${varName}\\s*=\\s*r?["']([^"']+)["']`, 'm');
    const match = scriptContent.match(regex);
    return match?.[1]?.trim();
}

function extractNumberVar(scriptContent: string, varName: string): number | undefined {
    const regex = new RegExp(`^\\s*${varName}\\s*=\\s*(\\d+)`, 'm');
    const match = scriptContent.match(regex);
    if (!match?.[1]) return undefined;
    const parsed = parseInt(match[1], 10);
    return Number.isNaN(parsed) ? undefined : parsed;
}

function loadSftpConfig(): SftpConfig {
    let scriptHost: string | undefined;
    let scriptPort: number | undefined;
    let scriptUser: string | undefined;
    let scriptPassword: string | undefined;
    let scriptRemoteDir: string | undefined;

    try {
        const scriptPath = path.join(__dirname, '../../scripts/solicitar_po.py');
        if (fs.existsSync(scriptPath)) {
            const content = fs.readFileSync(scriptPath, 'utf-8');
            scriptHost = extractStringVar(content, 'SFTP_HOST');
            scriptPort = extractNumberVar(content, 'SFTP_PORT');
            scriptUser = extractStringVar(content, 'SFTP_USER');
            scriptPassword = extractStringVar(content, 'SFTP_PASSWORD');
            scriptRemoteDir = extractStringVar(content, 'RUTA_SFTP');
        }
    } catch (err) {
        console.warn('No se pudo leer configuración SFTP desde solicitar_po.py, usando valores por defecto:', err);
    }

    const envPort = process.env.SFTP_PORT ? parseInt(process.env.SFTP_PORT, 10) : undefined;

    return {
        host: process.env.SFTP_HOST || scriptHost || FALLBACK_SFTP_CONFIG.host,
        port: (envPort && !Number.isNaN(envPort) ? envPort : undefined) || scriptPort || FALLBACK_SFTP_CONFIG.port,
        username: process.env.SFTP_USER || scriptUser || FALLBACK_SFTP_CONFIG.username,
        password: process.env.SFTP_PASSWORD || scriptPassword || FALLBACK_SFTP_CONFIG.password,
        remoteDir: process.env.SFTP_REMOTE_PATH || scriptRemoteDir || FALLBACK_SFTP_CONFIG.remoteDir
    };
}

export class SolicitarPOStrategy implements ProcessingStrategy {
    private validateFileNameAndDate(originalName: string): void {
        const fileName = originalName.trim();

        if (!fileName.toLowerCase().endsWith('.csv')) {
            throw new Error('El archivo debe ser de formato CSV (.csv).');
        }

        const match = fileName.match(/^(\d{4})(\d{2})(\d{2})Usftp665\.csv$/i);
        if (!match || !fileName.slice(8).startsWith('Usftp665.')) {
            throw new Error(
                'El nombre del archivo debe tener la estructura [AAAA][MM][DD]Usftp665.csv (por ejemplo: 20261123Usftp665.csv).'
            );
        }

        const year = parseInt(match[1], 10);
        const month = parseInt(match[2], 10);
        const day = parseInt(match[3], 10);

        const fileDate = new Date(year, month - 1, day);
        if (
            fileDate.getFullYear() !== year ||
            fileDate.getMonth() !== month - 1 ||
            fileDate.getDate() !== day
        ) {
            throw new Error(
                `La fecha indicada en el archivo (${match[1]}-${match[2]}-${match[3]}) no es una fecha calendario válida.`
            );
        }

        const now = new Date();
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

        if (fileDate.getTime() < today.getTime()) {
            throw new Error(
                `La fecha del archivo (${match[1]}-${match[2]}-${match[3]}) no puede ser anterior a la fecha actual.`
            );
        }
    }

    private async uploadFileToSftp(
        localFilePath: string,
        cleanFileName: string,
        config: SftpConfig
    ): Promise<string> {
        const sftp = new SftpClient('heracles-solicitar-po');

        sftp.on(
            'keyboard-interactive',
            (
                _name: string,
                _instructions: string,
                _instructionsLang: string,
                prompts: Array<{ prompt: string; echo: boolean }>,
                finish: (responses: string[]) => void
            ) => {
                finish(prompts.map(() => config.password));
            }
        );

        try {
            console.log(`Conectando al servidor SFTP ${config.host}:${config.port} como ${config.username}...`);

            await sftp.connect({
                host: config.host,
                port: config.port,
                username: config.username,
                password: config.password,
                tryKeyboard: true,
                readyTimeout: 30000,
                hostVerifier: () => true,
                algorithms: {
                    kex: {
                        append: [
                            'diffie-hellman-group-exchange-sha1',
                            'diffie-hellman-group14-sha1',
                            'diffie-hellman-group1-sha1'
                        ]
                    },
                    serverHostKey: {
                        append: ['ssh-dss']
                    },
                    cipher: {
                        append: ['aes256-cbc', 'aes192-cbc', 'aes128-cbc', '3des-cbc']
                    }
                } as any
            });

            // Verifica o crea las carpetas remotas (equivale al bucle chdir/mkdir del script Python)
            const segments = config.remoteDir.replace(/\\/g, '/').split('/').filter(Boolean);
            let currentPath = '';

            for (const folder of segments) {
                currentPath += `/${folder}`;
                const exists = await sftp.exists(currentPath);
                if (!exists) {
                    await sftp.mkdir(currentPath, false);
                }
            }

            const normalizedRemoteDir = currentPath || '/';
            const remoteFilePath =
                normalizedRemoteDir === '/'
                    ? `/${cleanFileName}`
                    : `${normalizedRemoteDir}/${cleanFileName}`;

            console.log(`Subiendo archivo '${cleanFileName}' hacia '${remoteFilePath}'...`);
            await sftp.put(localFilePath, remoteFilePath);

            const uploadedExists = await sftp.exists(remoteFilePath);
            if (!uploadedExists) {
                throw new Error(`No se pudo confirmar la presencia del archivo en ${remoteFilePath}.`);
            }

            console.log(`SUBIDO: Archivo disponible en SFTP (${remoteFilePath})`);
            return remoteFilePath;
        } finally {
            try {
                await sftp.end();
            } catch {
                // Ignorar error al cerrar sesión SFTP
            }
        }
    }

    public async execute(inputFilePath: string, originalName: string): Promise<OutputMetadata> {
        console.log('INICIANDO PROCESO: SOLICITAR PO (ENVÍO A SFTP)');

        try {
            if (!fs.existsSync(inputFilePath)) {
                throw new Error('No se encontró el archivo cargado en el servidor.');
            }

            const cleanFileName = path.basename(originalName.trim());
            this.validateFileNameAndDate(cleanFileName);

            const sftpConfig = loadSftpConfig();
            const remotePath = await this.uploadFileToSftp(inputFilePath, cleanFileName, sftpConfig);

            const size = getFileSize(inputFilePath);
            const csvInfo = getCsvInfoFast(inputFilePath);
            const uploadedAt = new Date().toISOString();

            console.log('¡PROCESO DE SOLICITAR PO FINALIZADO CON ÉXITO!');

            return {
                name: cleanFileName,
                size,
                rows: csvInfo.rows.toLocaleString('en-US'),
                downloadId: '',
                uploadedAt,
                remotePath
            };
        } catch (error: any) {
            // Si la validación o subida SFTP falla, limpiamos el archivo temporal en uploads
            if (inputFilePath && fs.existsSync(inputFilePath)) {
                try {
                    fs.unlinkSync(inputFilePath);
                } catch {
                    // Ignorar error al limpiar temporal
                }
            }

            const rawMessage = error?.message || String(error);
            if (
                rawMessage.includes('El archivo debe') ||
                rawMessage.includes('El nombre del archivo') ||
                rawMessage.includes('La fecha') ||
                rawMessage.includes('No se encontró')
            ) {
                throw error;
            }

            throw new Error(`Error al subir el archivo al SFTP: ${rawMessage}`);
        }
    }
}

import React from 'react';
import { FileSpreadsheet, Download, FileText, CheckCircle2, Calendar, Clock } from 'lucide-react';
import { formatBytes } from '../utils/fileHelpers';

interface FileCardProps {
    title: string;
    name: string;
    size: number;
    rows?: number | string;
    extension?: string;
    type: 'input' | 'output' | 'sftp';
    uploadedAt?: string;
    remotePath?: string;
    onClick?: () => void;
}

const formatUploadDateTime = (isoString?: string): { date: string; time: string } => {
    const parsed = isoString ? new Date(isoString) : new Date();
    const validDate = Number.isNaN(parsed.getTime()) ? new Date() : parsed;

    const day = String(validDate.getDate()).padStart(2, '0');
    const month = String(validDate.getMonth() + 1).padStart(2, '0');
    const year = validDate.getFullYear();

    const hours = String(validDate.getHours()).padStart(2, '0');
    const minutes = String(validDate.getMinutes()).padStart(2, '0');
    const seconds = String(validDate.getSeconds()).padStart(2, '0');

    return {
        date: `${day}/${month}/${year}`,
        time: `${hours}:${minutes}:${seconds}`,
    };
};

const FileCard: React.FC<FileCardProps> = ({
    title,
    name,
    size,
    rows,
    extension,
    type,
    uploadedAt,
    remotePath,
    onClick,
}) => {
    const isSuccessCard = type === 'output' || type === 'sftp';
    const uploadDateTime = type === 'sftp' ? formatUploadDateTime(uploadedAt) : null;

    return (
        <div
            onClick={onClick}
            className={`w-full max-w-xl mx-auto p-6 rounded-2xl shadow-md border flex items-center gap-6
            ${
                type === 'output'
                    ? 'bg-green-50 cursor-pointer hover:bg-green-100 hover:shadow-lg transition-all border-green-200'
                    : type === 'sftp'
                    ? 'bg-green-50 border-green-200'
                    : 'bg-white border-gray-100'
            }`}
        >
            <div
                className={`p-4 rounded-xl ${
                    isSuccessCard ? 'bg-green-500 text-white' : 'bg-brand-blue text-white'
                }`}
            >
                {type === 'output' ? (
                    <Download size={40} />
                ) : type === 'sftp' ? (
                    <CheckCircle2 size={40} />
                ) : (
                    <FileText size={40} />
                )}
            </div>
            <div className="flex-1 overflow-hidden">
                <p
                    className={`text-sm font-semibold mb-1 ${
                        type === 'sftp' ? 'text-green-700' : 'text-gray-500'
                    }`}
                >
                    {title}
                </p>
                <h3 className="text-lg font-bold text-gray-800 truncate" title={name}>
                    {name}
                </h3>

                {type === 'sftp' && uploadDateTime ? (
                    <>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-sm text-gray-600">
                            <span className="flex items-center gap-1.5">
                                <FileSpreadsheet size={16} /> {formatBytes(size)}
                            </span>
                            <span className="font-medium">•</span>
                            <span className="flex items-center gap-1.5">
                                <Calendar size={16} /> {uploadDateTime.date}
                            </span>
                            <span className="font-medium">•</span>
                            <span className="flex items-center gap-1.5">
                                <Clock size={16} /> {uploadDateTime.time}
                            </span>
                        </div>
                        {remotePath && (
                            <p
                                className="text-xs text-green-700/80 mt-1.5 font-medium truncate"
                                title={remotePath}
                            >
                                Destino SFTP: {remotePath}
                            </p>
                        )}
                    </>
                ) : (
                    <div className="flex items-center gap-4 mt-2 text-sm text-gray-600">
                        <span className="flex items-center gap-1">
                            <FileSpreadsheet size={16} /> {formatBytes(size)}
                        </span>
                        <span className="font-medium">•</span>
                        <span>{rows} Registros</span>
                        <span className="font-medium">•</span>
                        <span className="uppercase">{extension}</span>
                    </div>
                )}
            </div>
        </div>
    );
};

export default FileCard;

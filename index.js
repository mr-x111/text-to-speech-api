const express = require('express');
const cors = require('cors');
const axios = require('axios');
const fs = require('fs');
const path = require('path');
const app = express();

app.use(cors());
app.use(express.json());
app.use('/audio', express.static('audio'));

if (!fs.existsSync('audio')) fs.mkdirSync('audio');

const VOICES = {
    ar: [
        { id: 'ar-male-voicerss', name: 'رجل عربي', service: 'voicerss', lang: 'ar-ae' },
        { id: 'ar-female-voicerss', name: 'امرأة عربية', service: 'voicerss', lang: 'ar-ae' },
        { id: 'ar-male-azure', name: 'رجل عربي', service: 'azure', lang: 'ar-SA-Naayf' },
        { id: 'ar-female-azure', name: 'امرأة عربية', service: 'azure', lang: 'ar-SA-Zariyah' }
    ],
    en: [
        { id: 'en-male-google', name: 'Male English', service: 'google', lang: 'en' },
        { id: 'en-female-google', name: 'Female English', service: 'google', lang: 'en' },
        { id: 'en-male-azure', name: 'Male English', service: 'azure', lang: 'en-US-Aria' },
        { id: 'en-female-azure', name: 'Female English', service: 'azure', lang: 'en-US-Jenny' }
    ],
    es: [
        { id: 'es-male-google', name: 'Male Spanish', service: 'google', lang: 'es' },
        { id: 'es-female-google', name: 'Female Spanish', service: 'google', lang: 'es' },
        { id: 'es-male-azure', name: 'Male Spanish', service: 'azure', lang: 'es-ES-Alvaro' },
        { id: 'es-female-azure', name: 'Female Spanish', service: 'azure', lang: 'es-ES-Elvira' }
    ],
    ru: [
        { id: 'ru-male-google', name: 'Male Russian', service: 'google', lang: 'ru' },
        { id: 'ru-female-google', name: 'Female Russian', service: 'google', lang: 'ru' },
        { id: 'ru-male-azure', name: 'Male Russian', service: 'azure', lang: 'ru-RU-Dmitry' },
        { id: 'ru-female-azure', name: 'Female Russian', service: 'azure', lang: 'ru-RU-Svetlana' }
    ]
};

app.post('/tts', async (req, res) => {
    try {
        const { text, voice = 'ar-male-voicerss', service = 'auto' } = req.body;

        if (!text) {
            return res.status(400).json({ error: 'Text required' });
        }

        const selectedVoice = Object.values(VOICES).flat().find(v => v.id === voice);
        if (!selectedVoice) {
            return res.status(400).json({ error: 'Voice not available' });
        }

        let audioData;
        if (service === 'auto') {
            audioData = await generateTTS(text, selectedVoice);
        } else {
            audioData = await generateWithService(text, selectedVoice, service);
        }
        
        if (audioData) {
            const fileName = `tts_${Date.now()}.mp3`;
            const filePath = path.join(__dirname, 'audio', fileName);
            fs.writeFileSync(filePath, audioData);
            
            res.json({
                success: true,
                audioUrl: `${req.protocol}://${req.get('host')}/audio/${fileName}`,
                downloadUrl: `/download/${fileName}`,
                text: text,
                voice: selectedVoice.name,
                service: selectedVoice.service
            });
        } else {
            res.status(500).json({ error: 'TTS generation failed' });
        }

    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
});

async function generateTTS(text, voice) {
    const services = ['voicerss', 'azure', 'google'];
    
    for (const service of services) {
        try {
            const audioData = await generateWithService(text, voice, service);
            if (audioData) return audioData;
        } catch (error) {
            continue;
        }
    }
    return null;
}

async function generateWithService(text, voice, service) {
    switch(service) {
        case 'voicerss':
            return await generateVoiceRSS(text, voice);
        case 'azure':
            return await generateAzureTTS(text, voice);
        case 'google':
            return await generateGoogleTTS(text, voice);
        default:
            throw new Error('Unknown service');
    }
}

async function generateVoiceRSS(text, voice) {
    try {
        const response = await axios({
            method: 'GET',
            url: `https://api.voicerss.org/?key=free&hl=${voice.lang}&src=${encodeURIComponent(text)}&c=MP3&f=48khz_16bit_stereo`,
            responseType: 'arraybuffer',
            timeout: 10000
        });
        return response.data;
    } catch (error) {
        throw new Error('VoiceRSS failed');
    }
}

async function generateAzureTTS(text, voice) {
    try {
        const voiceName = voice.lang;
        const ssml = `
            <speak version="1.0" xml:lang="ar-SA">
                <voice name="${voiceName}">
                    ${text}
                </voice>
            </speak>`;
            
        const response = await axios({
            method: 'POST',
            url: 'https://eastus.tts.speech.microsoft.com/cognitiveservices/v1',
            headers: {
                'Content-Type': 'application/ssml+xml',
                'X-Microsoft-OutputFormat': 'audio-16khz-128kbitrate-mono-mp3',
                'Ocp-Apim-Subscription-Key': 'free'
            },
            data: ssml,
            responseType: 'arraybuffer',
            timeout: 10000
        });
        return response.data;
    } catch (error) {
        throw new Error('Azure TTS failed');
    }
}

async function generateGoogleTTS(text, voice) {
    try {
        const lang = voice.lang.length === 2 ? voice.lang : voice.lang.split('-')[0];
        const ttsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(text)}&tl=${lang}&client=tw-ob`;
        
        const response = await axios({
            method: 'GET',
            url: ttsUrl,
            responseType: 'arraybuffer',
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'Referer': 'https://translate.google.com/'
            },
            timeout: 10000
        });
        return response.data;
    } catch (error) {
        throw new Error('Google TTS failed');
    }
}

app.get('/download/:filename', (req, res) => {
    const filename = req.params.filename;
    const filePath = path.join(__dirname, 'audio', filename);
    if (fs.existsSync(filePath)) {
        res.download(filePath);
    } else {
        res.status(404).json({ error: 'File not found' });
    }
});

app.get('/audio/:filename', (req, res) => {
    const filename = req.params.filename;
    const filePath = path.join(__dirname, 'audio', filename);
    if (fs.existsSync(filePath)) {
        res.sendFile(filePath);
    } else {
        res.status(404).json({ error: 'File not found' });
    }
});

app.get('/voices', (req, res) => {
    res.json({ voices: VOICES });
});

app.get('/services', (req, res) => {
    res.json({ 
        services: ['voicerss', 'azure', 'google', 'auto'],
        description: {
            'voicerss': 'خدمة مجانية تدعم الأصوات العربية الذكورية',
            'azure': 'خدمة Microsoft Azure مع أصوات عالية الجودة',
            'google': 'خدمة Google الأساسية',
            'auto': 'الاختيار التلقائي لأفضل خدمة متاحة'
        }
    });
});

app.post('/batch-tts', async (req, res) => {
    try {
        const { texts, voice = 'ar-male-voicerss', service = 'auto' } = req.body;
        
        if (!texts || !Array.isArray(texts)) {
            return res.status(400).json({ error: 'Texts array required' });
        }

        const results = [];
        const selectedVoice = Object.values(VOICES).flat().find(v => v.id === voice);
        
        for (const text of texts.slice(0, 5)) {
            let audioData;
            if (service === 'auto') {
                audioData = await generateTTS(text, selectedVoice);
            } else {
                audioData = await generateWithService(text, selectedVoice, service);
            }
            
            if (audioData) {
                const fileName = `batch_${Date.now()}_${Math.random().toString(36).substring(7)}.mp3`;
                const filePath = path.join(__dirname, 'audio', fileName);
                fs.writeFileSync(filePath, audioData);
                
                results.push({
                    text,
                    audioUrl: `${req.protocol}://${req.get('host')}/audio/${fileName}`,
                    success: true,
                    service: selectedVoice.service
                });
            } else {
                results.push({
                    text,
                    success: false,
                    error: 'Conversion failed'
                });
            }
        }

        res.json({ results });
    } catch (error) {
        res.status(500).json({ error: 'Processing error' });
    }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`TTS API running on port ${PORT}`);
});

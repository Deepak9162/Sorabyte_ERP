const mongoose = require('mongoose');

const instituteSettingsSchema = new mongoose.Schema({
  schoolName: { type: String, trim: true, default: 'Sorabyte Public School' },
  address: { type: String, trim: true, default: 'Your School Campus, City, State' },
  phone: { type: String, trim: true, default: '' },
  email: { type: String, trim: true, default: '' },
  website: { type: String, trim: true, default: 'www.sorabyte.in' },
  affiliation: { type: String, trim: true, default: '' },
  udiseCode: { type: String, trim: true, default: '10164102145' },
  registrationNo: { type: String, trim: true, default: '21812312026441431503' },
  logo: { type: String, trim: true, default: '/schoollogo.png' },
  workingDays: {
    type: [String],
    default: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  },
  monthlyFeeDueDate: {
    type: Number,
    default: 10,
    min: 1,
    max: 28
  },
  principalName: {
    type: String,
    trim: true,
    default: 'Chandra Mohan Tiwari',
  },
  directorName: {
    type: String,
    trim: true,
    default: 'Chandra Mohan Tiwari',
  }
}, { timestamps: true });

module.exports = mongoose.model('InstituteSettings', instituteSettingsSchema);
